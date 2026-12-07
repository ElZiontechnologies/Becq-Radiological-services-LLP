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
import com.becq.qamanager.compliance.common.Like;
import com.becq.qamanager.compliance.common.Paged;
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
			SELECT i.id, i.name, i.instrument_type, i.make, i.model, i.serial_no, i.range_text, i.remarks,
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

	/** The equipment, or that whose name, type, make, model, serial number or remarks contain the search text. */
	public Paged<Instrument> list(int wanted, String search) {
		String where = " WHERE (:all OR i.name ILIKE :like OR i.instrument_type ILIKE :like OR i.make ILIKE :like"
				+ " OR coalesce(i.model, '') ILIKE :like OR i.serial_no ILIKE :like OR coalesce(i.remarks, '') ILIKE :like)";
		long total = jdbc.sql("SELECT count(*) FROM instrument i" + where)
			.param("all", Like.blank(search))
			.param("like", Like.containing(search))
			.query(Long.class)
			.single();
		int page = Paged.clamp(wanted, total);
		List<Instrument> items = jdbc.sql(SELECT + where + " ORDER BY i.valid_until NULLS FIRST, i.name, i.id LIMIT :size OFFSET :skip")
			.param("all", Like.blank(search))
			.param("like", Like.containing(search))
			.param("size", Paged.SIZE)
			.param("skip", (long) (page - 1) * Paged.SIZE)
			.query((rs, n) -> map(rs))
			.list();
		return new Paged<>(items, total, page, Paged.SIZE);
	}

	public Instrument get(long id) {
		return jdbc.sql(SELECT + " WHERE i.id = :id").param("id", id).query((rs, n) -> map(rs)).optional()
			.orElseThrow(() -> ComplianceException.notFound("Equipment"));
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
		lock(id);
		Instrument existing = get(id);
		InstrumentForm c = validate(form);
		Long fileId = file == null || file.isEmpty() ? existing.fileId() : upload(file, user);
		bind(jdbc.sql("""
				UPDATE instrument SET name = :name, instrument_type = :type, make = :make, model = :model,
				       serial_no = :serial, range_text = :range, remarks = :remarks, valid_until = :until,
				       file_id = :file, updated_by = :user, updated_at = now()
				WHERE id = :id"""), c, fileId, user)
			.param("id", id).update();
		if (existing.fileId() != null && !existing.fileId().equals(fileId)) {
			files.delete(existing.fileId());
		}
		audit.record(user.id(), "UPDATED", "instrument", id, details(c));
		return get(id);
	}

	/** Puts a file on a record, replacing the one it had. */
	@Transactional
	public Instrument attachFile(long id, MultipartFile file, SessionUser user) {
		lock(id);
		Instrument before = get(id);
		if (file == null || file.isEmpty()) {
			throw ComplianceException.invalid("file", "Choose a file");
		}
		long fileId = files.store(file, "instrument", user).id();
		setFile(id, fileId, user);
		if (before.fileId() != null) {
			files.delete(before.fileId());
		}
		audit.record(user.id(), "FILE_ATTACHED", "instrument", id, Map.of("fileId", fileId));
		return get(id);
	}

	/** Deletes only the file; the record stays. */
	@Transactional
	public Instrument removeFile(long id, SessionUser user) {
		lock(id);
		Instrument before = get(id);
		if (before.fileId() == null) {
			throw ComplianceException.invalid(null, "There is no file to delete");
		}
		setFile(id, null, user);
		files.delete(before.fileId());
		audit.record(user.id(), "FILE_DELETED", "instrument", id, Map.of("fileName", before.fileName()));
		return get(id);
	}

	/** Makes a second change to the same record wait for this one, so it sees the result (or "not found"). */
	private void lock(long id) {
		jdbc.sql("SELECT id FROM instrument WHERE id = :id FOR UPDATE").param("id", id).query(Long.class).optional()
			.orElseThrow(() -> ComplianceException.notFound("Equipment"));
	}

	private void setFile(long id, Long fileId, SessionUser user) {
		jdbc.sql("UPDATE instrument SET file_id = :file, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("file", fileId, java.sql.Types.BIGINT).param("user", user.id()).param("id", id).update();
	}

	/** Removes the equipment and its certificate. The audit log keeps what was deleted. */
	@Transactional
	public void delete(long id, SessionUser user) {
		lock(id);
		Instrument i = get(id);
		jdbc.sql("DELETE FROM instrument WHERE id = :id").param("id", id).update();
		if (i.fileId() != null) {
			files.delete(i.fileId());
		}
		audit.record(user.id(), "DELETED", "instrument", id, Map.of("name", i.name(), "serialNo", i.serialNo()));
	}

	private Instrument map(ResultSet rs) throws SQLException {
		LocalDate now = today.date();
		LocalDate until = rs.getObject("valid_until", LocalDate.class);
		return new Instrument(rs.getLong("id"), rs.getString("name"), rs.getString("instrument_type"),
				rs.getString("make"), rs.getString("model"), rs.getString("serial_no"), rs.getString("range_text"),
				rs.getString("remarks"), until, rs.getObject("file_id", Long.class),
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
