package com.becq.qamanager.compliance.aerb;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.common.Paged;
import com.becq.qamanager.compliance.common.ValidityStatus;
import com.becq.qamanager.compliance.files.FileStorageService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** CO-01: BECQ's own AERB and SRF certificates. Alerts start 60 days before expiry. */
@Service
public class AuthorisationService {

	public static final int ALERT_DAYS = 60;
	static final int MAX_NUMBER_LENGTH = 20;
	/** The equipment types a certificate can be for. Same codes as the Equipment Register. */
	static final List<String> TYPES = List.of("FIXED_RADIOGRAPHY", "MOBILE_PORTABLE_RADIOGRAPHY", "C_ARM", "CATH_LAB",
			"MAMMOGRAPHY", "IOPA", "OPG", "CBCT", "BMD");

	private static final String SELECT = """
			SELECT a.id, a.authorisation_type, a.certificate_no, a.valid_from, a.valid_until, a.file_id,
			       f.original_name, a.remarks
			FROM becq_authorisation a LEFT JOIN stored_file f ON f.id = a.file_id
			""";

	private final JdbcClient jdbc;
	private final FileStorageService files;
	private final ComplianceAudit audit;
	private final IndiaToday today;

	public AuthorisationService(JdbcClient jdbc, FileStorageService files, ComplianceAudit audit, IndiaToday today) {
		this.jdbc = jdbc;
		this.files = files;
		this.audit = audit;
		this.today = today;
	}

	/** The two kinds of certificate, kept in one table. */
	public static final List<String> KINDS = List.of("AERB", "SRF");

	public Paged<Authorisation> list(String kind, int wanted) {
		long total = jdbc.sql("SELECT count(*) FROM becq_authorisation WHERE kind = :kind").param("kind", kind)
			.query(Long.class).single();
		int page = Paged.clamp(wanted, total);
		List<Authorisation> items = jdbc.sql(SELECT + " WHERE a.kind = :kind ORDER BY a.valid_until, a.id LIMIT :size OFFSET :skip")
			.param("kind", kind)
			.param("size", Paged.SIZE)
			.param("skip", (long) (page - 1) * Paged.SIZE)
			.query((rs, n) -> map(rs))
			.list();
		return new Paged<>(items, total, page, Paged.SIZE);
	}

	public Authorisation get(String kind, long id) {
		return jdbc.sql(SELECT + " WHERE a.id = :id AND a.kind = :kind").param("id", id).param("kind", kind)
			.query((rs, n) -> map(rs)).optional()
			.orElseThrow(() -> ComplianceException.notFound("Certificate"));
	}

	private Authorisation map(ResultSet rs) throws SQLException {
		LocalDate now = today.date();
		LocalDate until = rs.getObject("valid_until", LocalDate.class);
		return new Authorisation(rs.getLong("id"), rs.getString("authorisation_type"), rs.getString("certificate_no"),
				rs.getObject("valid_from", LocalDate.class), until, rs.getObject("file_id", Long.class),
				rs.getString("original_name"), rs.getString("remarks"), ValidityStatus.of(until, now, ALERT_DAYS),
				ChronoUnit.DAYS.between(now, until));
	}

	@Transactional
	public Authorisation create(String kind, AuthorisationForm form, MultipartFile file, SessionUser user) {
		Clean c = validate(form);
		Long fileId = upload(file, user);
		long id = jdbc.sql("""
				INSERT INTO becq_authorisation (kind, authorisation_type, certificate_no, valid_from, valid_until, file_id,
				                                remarks, created_by, updated_by)
				VALUES (:kind, :type, :no, :from, :until, :file, :remarks, :user, :user) RETURNING id""")
			.param("kind", kind).param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId).param("remarks", c.remarks())
			.param("user", user.id())
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", "becq_authorisation", id, details(kind, c, form, fileId));
		return get(kind, id);
	}

	@Transactional
	public Authorisation update(String kind, long id, AuthorisationForm form, MultipartFile file, SessionUser user) {
		lock(kind, id);
		Authorisation existing = get(kind, id);
		Clean c = validate(form);
		Long fileId = file != null && !file.isEmpty() ? upload(file, user) : existing.fileId();
		jdbc.sql("""
				UPDATE becq_authorisation SET authorisation_type = :type, certificate_no = :no, valid_from = :from,
				       valid_until = :until, file_id = :file, remarks = :remarks, updated_by = :user, updated_at = now()
				WHERE id = :id""")
			.param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId).param("remarks", c.remarks())
			.param("user", user.id()).param("id", id)
			.update();
		if (existing.fileId() != null && !existing.fileId().equals(fileId)) {
			files.delete(existing.fileId());
		}
		audit.record(user.id(), "UPDATED", "becq_authorisation", id, details(kind, c, form, fileId));
		return get(kind, id);
	}

	/** Puts a file on a record, replacing the one it had. */
	@Transactional
	public Authorisation attachFile(String kind, long id, MultipartFile file, SessionUser user) {
		lock(kind, id);
		Authorisation before = get(kind, id);
		if (file == null || file.isEmpty()) {
			throw ComplianceException.invalid("file", "Choose a file");
		}
		long fileId = files.store(file, "becq_authorisation", user).id();
		setFile(id, fileId, user);
		if (before.fileId() != null) {
			files.delete(before.fileId());
		}
		audit.record(user.id(), "FILE_ATTACHED", "becq_authorisation", id, Map.of("fileId", fileId));
		return get(kind, id);
	}

	/** Deletes only the file; the record stays. */
	@Transactional
	public Authorisation removeFile(String kind, long id, SessionUser user) {
		lock(kind, id);
		Authorisation before = get(kind, id);
		if (before.fileId() == null) {
			throw ComplianceException.invalid(null, "There is no file to delete");
		}
		setFile(id, null, user);
		files.delete(before.fileId());
		audit.record(user.id(), "FILE_DELETED", "becq_authorisation", id, Map.of("fileName", before.fileName()));
		return get(kind, id);
	}

	/** Makes a second change to the same record wait for this one, so it sees the result (or "not found"). */
	private void lock(String kind, long id) {
		jdbc.sql("SELECT id FROM becq_authorisation WHERE id = :id AND kind = :kind FOR UPDATE").param("id", id)
			.param("kind", kind).query(Long.class).optional()
			.orElseThrow(() -> ComplianceException.notFound("Certificate"));
	}

	private void setFile(long id, Long fileId, SessionUser user) {
		jdbc.sql("UPDATE becq_authorisation SET file_id = :file, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("file", fileId, java.sql.Types.BIGINT).param("user", user.id()).param("id", id).update();
	}

	/** Removes the certificate and its file. The audit log keeps what was deleted. */
	@Transactional
	public void delete(String kind, long id, SessionUser user) {
		lock(kind, id);
		Authorisation a = get(kind, id);
		jdbc.sql("DELETE FROM becq_authorisation WHERE id = :id").param("id", id).update();
		if (a.fileId() != null) {
			files.delete(a.fileId());
		}
		audit.record(user.id(), "DELETED", "becq_authorisation", id,
				Map.of("certificateNo", a.certificateNo(), "validUntil", a.validUntil().toString()));
	}

	private Long upload(MultipartFile file, SessionUser user) {
		if (file == null || file.isEmpty()) {
			return null;
		}
		return files.store(file, "becq_authorisation", user).id();
	}

	record Clean(String type, String no, String remarks) {
	}

	/** Package-private for tests. */
	static Clean validate(AuthorisationForm f) {
		String type = trim(f.authorisationType());
		String no = trim(f.certificateNo());
		String remarks = trim(f.remarks());
		if (type == null || !TYPES.contains(type)) {
			throw ComplianceException.invalid("authorisationType", "Choose the type");
		}
		if (no == null) {
			throw ComplianceException.invalid("certificateNo", "Enter the certificate number");
		}
		if (no.length() > MAX_NUMBER_LENGTH) {
			throw ComplianceException.invalid("certificateNo", "Use at most " + MAX_NUMBER_LENGTH + " characters");
		}
		if (f.validFrom() == null) {
			throw ComplianceException.invalid("validFrom", "Enter the valid-from date");
		}
		if (f.validUntil() == null) {
			throw ComplianceException.invalid("validUntil", "Enter the valid-until date");
		}
		if (f.validUntil().isBefore(f.validFrom())) {
			throw ComplianceException.invalid("validUntil", "Valid until must be on or after valid from");
		}
		if (remarks != null && remarks.length() > 500) {
			throw ComplianceException.invalid("remarks", "Use at most 500 characters");
		}
		return new Clean(type, no, remarks);
	}

	private static String trim(String s) {
		if (s == null) {
			return null;
		}
		String t = s.strip();
		return t.isEmpty() ? null : t;
	}

	private static Map<String, Object> details(String kind, Clean c, AuthorisationForm f, Long fileId) {
		Map<String, Object> d = new LinkedHashMap<>();
		d.put("kind", kind);
		d.put("type", c.type());
		d.put("no", c.no());
		d.put("validFrom", f.validFrom().toString());
		d.put("validUntil", f.validUntil().toString());
		d.put("fileId", fileId);
		return d;
	}
}
