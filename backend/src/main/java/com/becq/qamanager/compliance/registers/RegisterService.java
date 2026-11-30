package com.becq.qamanager.compliance.registers;

import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.files.FileStorageService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** List, add, edit and (de)activate for every {@link Register}. Nothing is ever deleted. */
@Service
public class RegisterService {

	private final JdbcClient jdbc;
	private final FileStorageService files;
	private final ComplianceAudit audit;
	private final IndiaToday today;
	private final RegisterCatalog catalog;

	public RegisterService(JdbcClient jdbc, FileStorageService files, ComplianceAudit audit, IndiaToday today,
			RegisterCatalog catalog) {
		this.jdbc = jdbc;
		this.files = files;
		this.audit = audit;
		this.today = today;
		this.catalog = catalog;
	}

	public List<Map<String, Object>> list(String key, boolean includeInactive) {
		Register r = catalog.get(key);
		String cols = r.fields().stream().map(f -> "t." + f.column()).collect(Collectors.joining(", "));
		List<Map<String, Object>> rows = jdbc.sql("SELECT t.id, t.active, t.file_id, f.original_name, " + cols
				+ " FROM " + r.table() + " t LEFT JOIN stored_file f ON f.id = t.file_id"
				+ " WHERE t.active OR :all ORDER BY t.active DESC, " + r.orderBy())
			.param("all", includeInactive)
			.query()
			.listOfRows();
		LocalDate now = today.date();
		List<Map<String, Object>> out = new ArrayList<>();
		for (Map<String, Object> row : rows) {
			Map<String, Object> m = new LinkedHashMap<>();
			m.put("id", row.get("id"));
			m.put("active", row.get("active"));
			m.put("fileId", row.get("file_id"));
			m.put("fileName", row.get("original_name"));
			for (Field f : r.fields()) {
				Object v = row.get(f.column());
				if (v instanceof Date d) {
					v = d.toLocalDate();
				}
				if (f.kind() == Field.Kind.CHOICES && v instanceof String s) {
					v = s.isEmpty() ? List.of() : List.of(s.split(","));
				}
				m.put(f.name(), v);
			}
			if (r.derive() != null) {
				r.derive().accept(m, now);
			}
			out.add(m);
		}
		return out;
	}

	public Map<String, Object> get(String key, long id) {
		return list(key, true).stream().filter(m -> ((Number) m.get("id")).longValue() == id).findFirst()
			.orElseThrow(() -> ComplianceException.notFound("Record"));
	}

	@Transactional
	public Map<String, Object> create(String key, Map<String, String> params, MultipartFile file, SessionUser user) {
		Register r = catalog.get(key);
		Map<String, Object> values = parse(r, params);
		Long fileId = upload(r, file, user);
		List<String> cols = new ArrayList<>(r.fields().stream().map(Field::column).toList());
		cols.add("file_id");
		cols.add("created_by");
		cols.add("updated_by");
		String sql = "INSERT INTO " + r.table() + " (" + String.join(", ", cols) + ") VALUES ("
				+ cols.stream().map(c -> ":" + c).collect(Collectors.joining(", ")) + ") RETURNING id";
		JdbcClient.StatementSpec st = jdbc.sql(sql);
		for (Field f : r.fields()) {
			st = st.param(f.column(), toDb(f, values.get(f.name())));
		}
		long id = st.param("file_id", fileId).param("created_by", user.id()).param("updated_by", user.id())
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", r.table(), id, auditDetails(values, fileId));
		return get(key, id);
	}

	@Transactional
	public Map<String, Object> update(String key, long id, Map<String, String> params, MultipartFile file,
			SessionUser user) {
		Register r = catalog.get(key);
		Map<String, Object> existing = get(key, id);
		if (!Boolean.TRUE.equals(existing.get("active"))) {
			throw ComplianceException.invalid(null, "Reactivate this record before editing it");
		}
		Map<String, Object> values = parse(r, params);
		Long fileId = file != null && !file.isEmpty() ? upload(r, file, user) : (Long) existing.get("fileId");
		String sets = r.fields().stream().map(f -> f.column() + " = :" + f.column()).collect(Collectors.joining(", "));
		JdbcClient.StatementSpec st = jdbc.sql("UPDATE " + r.table() + " SET " + sets
				+ ", file_id = :file_id, updated_by = :updated_by, updated_at = now() WHERE id = :id");
		for (Field f : r.fields()) {
			st = st.param(f.column(), toDb(f, values.get(f.name())));
		}
		st.param("file_id", fileId).param("updated_by", user.id()).param("id", id).update();
		audit.record(user.id(), "UPDATED", r.table(), id, auditDetails(values, fileId));
		return get(key, id);
	}

	@Transactional
	public Map<String, Object> setActive(String key, long id, boolean active, SessionUser user) {
		Register r = catalog.get(key);
		get(key, id);
		jdbc.sql("UPDATE " + r.table() + " SET active = :a, updated_by = :u, updated_at = now() WHERE id = :id")
			.param("a", active).param("u", user.id()).param("id", id).update();
		audit.record(user.id(), active ? "REACTIVATED" : "DEACTIVATED", r.table(), id, null);
		return get(key, id);
	}

	private Long upload(Register r, MultipartFile file, SessionUser user) {
		if (file == null || file.isEmpty()) {
			return null;
		}
		return files.store(file, r.table(), user).id();
	}

	/** Checks every field and returns typed values by field name. Package-private for tests. */
	static Map<String, Object> parse(Register r, Map<String, String> params) {
		Map<String, Object> values = new LinkedHashMap<>();
		for (Field f : r.fields()) {
			values.put(f.name(), parseField(f, params.get(f.name())));
		}
		if (r.check() != null) {
			r.check().accept(values);
		}
		return values;
	}

	private static Object parseField(Field f, String raw) {
		String s = raw == null ? null : raw.strip();
		if (s == null || s.isEmpty()) {
			if (f.required()) {
				throw ComplianceException.invalid(f.name(), "This field is required");
			}
			return f.kind() == Field.Kind.CHOICES ? List.of() : null;
		}
		return switch (f.kind()) {
			case TEXT -> {
				if (s.length() > f.max()) {
					throw ComplianceException.invalid(f.name(), "Use at most " + f.max() + " characters");
				}
				yield s;
			}
			case DATE -> {
				try {
					yield LocalDate.parse(s);
				}
				catch (DateTimeParseException ex) {
					throw ComplianceException.invalid(f.name(), "Enter a valid date");
				}
			}
			case DECIMAL -> {
				try {
					BigDecimal d = new BigDecimal(s);
					if (d.abs().compareTo(new BigDecimal("9999")) > 0) {
						throw ComplianceException.invalid(f.name(), "The number is too large");
					}
					yield d;
				}
				catch (NumberFormatException ex) {
					throw ComplianceException.invalid(f.name(), "Enter a number");
				}
			}
			case ID -> {
				try {
					yield Long.parseLong(s);
				}
				catch (NumberFormatException ex) {
					throw ComplianceException.invalid(f.name(), "Choose a valid item");
				}
			}
			case CHOICE -> {
				if (!f.options().contains(s)) {
					throw ComplianceException.invalid(f.name(), "Choose one of the listed options");
				}
				yield s;
			}
			case CHOICES -> {
				List<String> picked = new ArrayList<>();
				for (String p : s.split(",")) {
					String t = p.strip();
					if (t.isEmpty()) {
						continue;
					}
					if (!f.options().contains(t)) {
						throw ComplianceException.invalid(f.name(), "Choose from the listed options");
					}
					if (!picked.contains(t)) {
						picked.add(t);
					}
				}
				if (picked.isEmpty() && f.required()) {
					throw ComplianceException.invalid(f.name(), "Choose at least one");
				}
				yield List.copyOf(picked);
			}
		};
	}

	@SuppressWarnings("unchecked")
	private static Object toDb(Field f, Object v) {
		if (f.kind() == Field.Kind.CHOICES) {
			return String.join(",", (List<String>) v);
		}
		return v;
	}

	private static Map<String, Object> auditDetails(Map<String, Object> values, Long fileId) {
		Map<String, Object> d = new LinkedHashMap<>();
		values.forEach((k, v) -> d.put(k, v == null ? null : v.toString()));
		d.put("fileId", fileId);
		return d;
	}
}
