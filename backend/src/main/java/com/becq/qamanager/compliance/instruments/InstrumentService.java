package com.becq.qamanager.compliance.instruments;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.files.FileStorageService;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Instrument;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** BECQ's testing equipments, each with its certificate and validity date. Alerts start 45 days before it ends. */
@Service
public class InstrumentService {

	private static final String SELECT = """
			SELECT i.id, i.name, i.instrument_type, i.make, i.model, i.serial_no, i.range_text, i.remarks, i.active,
			       i.valid_until, i.file_id, f.original_name AS file_name
			FROM instrument i LEFT JOIN stored_file f ON f.id = i.file_id
			""";

	private final JdbcClient jdbc;
	private final FileStorageService files;
	private final ComplianceAudit audit;
	private final IndiaToday today;

	public InstrumentService(JdbcClient jdbc, FileStorageService files, ComplianceAudit audit, IndiaToday today) {
		this.jdbc = jdbc;
		this.files = files;
		this.audit = audit;
		this.today = today;
	}

	public List<Instrument> list(boolean includeInactive) {
		return jdbc.sql(SELECT + " WHERE i.active OR :all ORDER BY i.active DESC, i.valid_until NULLS FIRST, i.name")
			.param("all", includeInactive)
			.query((rs, n) -> map(rs))
			.list();
	}

	public Instrument get(long id) {
		return jdbc.sql(SELECT + " WHERE i.id = :id").param("id", id).query((rs, n) -> map(rs)).optional()
			.orElseThrow(() -> ComplianceException.notFound("Instrument"));
	}

	@Transactional
	public Instrument create(InstrumentForm form, MultipartFile file, SessionUser user) {
		InstrumentForm c = validate(form);
		long id = bind(jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, model, serial_no, range_text, remarks, valid_until,
				                        file_id, created_by, updated_by)
				VALUES (:name, :type, :make, :model, :serial, :range, :remarks, :until, :file, :user, :user)
				RETURNING id"""), c, upload(file, user), user)
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", "instrument", id, details(c));
		return get(id);
	}

	@Transactional
	public Instrument update(long id, InstrumentForm form, MultipartFile file, SessionUser user) {
		Instrument existing = get(id);
		if (!existing.active()) {
			throw ComplianceException.invalid(null, "Reactivate this equipment before changing it");
		}
		InstrumentForm c = validate(form);
		Long fileId = file == null || file.isEmpty() ? existing.fileId() : upload(file, user);
		bind(jdbc.sql("""
				UPDATE instrument SET name = :name, instrument_type = :type, make = :make, model = :model,
				       serial_no = :serial, range_text = :range, remarks = :remarks, valid_until = :until,
				       file_id = :file, updated_by = :user, updated_at = now()
				WHERE id = :id"""), c, fileId, user)
			.param("id", id).update();
		audit.record(user.id(), "UPDATED", "instrument", id, details(c));
		return get(id);
	}

	@Transactional
	public Instrument setActive(long id, boolean active, SessionUser user) {
		get(id);
		jdbc.sql("UPDATE instrument SET active = :a, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("a", active).param("user", user.id()).param("id", id).update();
		audit.record(user.id(), active ? "REACTIVATED" : "DEACTIVATED", "instrument", id, null);
		return get(id);
	}

	private Instrument map(ResultSet rs) throws SQLException {
		LocalDate now = today.date();
		LocalDate until = rs.getObject("valid_until", LocalDate.class);
		return new Instrument(rs.getLong("id"), rs.getString("name"), rs.getString("instrument_type"),
				rs.getString("make"), rs.getString("model"), rs.getString("serial_no"), rs.getString("range_text"),
				rs.getString("remarks"), rs.getBoolean("active"), until, rs.getObject("file_id", Long.class),
				rs.getString("file_name"), Calibrations.status(until, now),
				until == null ? null : ChronoUnit.DAYS.between(now, until));
	}

	private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec spec, InstrumentForm c, Long fileId,
			SessionUser user) {
		return spec.param("name", c.name()).param("type", c.instrumentType()).param("make", c.make())
			.param("model", c.model()).param("serial", c.serialNo()).param("range", c.rangeText())
			.param("remarks", c.remarks()).param("until", c.validUntil()).param("file", fileId)
			.param("user", user.id());
	}

	private static Map<String, Object> details(InstrumentForm c) {
		return Map.of("name", c.name(), "serialNo", c.serialNo(), "validUntil", c.validUntil().toString());
	}

	/** Trims and checks every field. Package-private for tests. */
	static InstrumentForm validate(InstrumentForm f) {
		InstrumentForm c = new InstrumentForm(required(f.name(), "name", "Enter the instrument name", 120),
				required(f.instrumentType(), "instrumentType", "Enter the type", 80),
				required(f.make(), "make", "Enter the make", 80), optional(f.model(), "model", 80),
				required(f.serialNo(), "serialNo", "Enter the serial number", 60),
				optional(f.rangeText(), "rangeText", 150), optional(f.remarks(), "remarks", 500), f.validUntil());
		if (c.validUntil() == null) {
			throw ComplianceException.invalid("validUntil", "Enter the valid until date");
		}
		return c;
	}

	private Long upload(MultipartFile file, SessionUser user) {
		return file == null || file.isEmpty() ? null : files.store(file, "instrument", user).id();
	}

	private static String required(String value, String field, String missing, int max) {
		String v = optional(value, field, max);
		if (v == null) {
			throw ComplianceException.invalid(field, missing);
		}
		return v;
	}

	private static String optional(String value, String field, int max) {
		if (value == null || value.isBlank()) {
			return null;
		}
		String v = value.strip();
		if (v.length() > max) {
			throw ComplianceException.invalid(field, "Use at most " + max + " characters");
		}
		return v;
	}
}
