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
import com.becq.qamanager.compliance.common.Like;
import com.becq.qamanager.compliance.common.Paged;
import com.becq.qamanager.compliance.common.ValidityStatus;
import com.becq.qamanager.compliance.files.FileStorageService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** CO-01: BECQ's own AERB authorisations, each with its AERB and SRF certificate files. Alerts start 60 days before expiry. */
@Service
public class AuthorisationService {

	public static final int ALERT_DAYS = 60;
	static final int MAX_NUMBER_LENGTH = 20;
	/** The equipment types a certificate can be for. Same codes as the Equipment Register. */
	static final List<String> TYPES = List.of("FIXED_RADIOGRAPHY", "MOBILE_PORTABLE_RADIOGRAPHY", "C_ARM", "CATH_LAB",
			"MAMMOGRAPHY", "IOPA", "OPG", "CBCT", "BMD");

	/** The two files a record holds. The column names are fixed here, never taken from a request. */
	public enum Slot {
		AERB("file_id"), SRF("srf_file_id");

		private final String column;

		Slot(String column) {
			this.column = column;
		}
	}

	private static final String SELECT = """
			SELECT a.id, a.authorisation_type, a.certificate_no, a.valid_from, a.valid_until, a.file_id,
			       f.original_name, a.srf_file_id, sf.original_name AS srf_name, a.remarks
			FROM becq_authorisation a
			LEFT JOIN stored_file f ON f.id = a.file_id
			LEFT JOIN stored_file sf ON sf.id = a.srf_file_id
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

	/** The certificates, or those whose number, type or remarks contain the search text. */
	public Paged<Authorisation> list(int wanted, String search) {
		String where = " WHERE (:all OR a.certificate_no ILIKE :like OR replace(a.authorisation_type, '_', ' ') ILIKE :like"
				+ " OR coalesce(a.remarks, '') ILIKE :like)";
		long total = jdbc.sql("SELECT count(*) FROM becq_authorisation a" + where)
			.param("all", Like.blank(search))
			.param("like", Like.containing(search))
			.query(Long.class)
			.single();
		int page = Paged.clamp(wanted, total);
		List<Authorisation> items = jdbc.sql(SELECT + where + " ORDER BY a.valid_until, a.id LIMIT :size OFFSET :skip")
			.param("all", Like.blank(search))
			.param("like", Like.containing(search))
			.param("size", Paged.SIZE)
			.param("skip", (long) (page - 1) * Paged.SIZE)
			.query((rs, n) -> map(rs))
			.list();
		return new Paged<>(items, total, page, Paged.SIZE);
	}

	public Authorisation get(long id) {
		return jdbc.sql(SELECT + " WHERE a.id = :id").param("id", id).query((rs, n) -> map(rs)).optional()
			.orElseThrow(() -> ComplianceException.notFound("Certificate"));
	}

	private Authorisation map(ResultSet rs) throws SQLException {
		LocalDate now = today.date();
		LocalDate until = rs.getObject("valid_until", LocalDate.class);
		return new Authorisation(rs.getLong("id"), rs.getString("authorisation_type"), rs.getString("certificate_no"),
				rs.getObject("valid_from", LocalDate.class), until, rs.getObject("file_id", Long.class),
				rs.getString("original_name"), rs.getObject("srf_file_id", Long.class), rs.getString("srf_name"),
				rs.getString("remarks"), ValidityStatus.of(until, now, ALERT_DAYS),
				ChronoUnit.DAYS.between(now, until));
	}

	@Transactional
	public Authorisation create(AuthorisationForm form, MultipartFile file, MultipartFile srfFile, SessionUser user) {
		Clean c = validate(form);
		Long fileId = upload(file, user);
		Long srfFileId = upload(srfFile, user);
		long id = jdbc.sql("""
				INSERT INTO becq_authorisation (authorisation_type, certificate_no, valid_from, valid_until, file_id,
				                                srf_file_id, remarks, created_by, updated_by)
				VALUES (:type, :no, :from, :until, :file, :srf, :remarks, :user, :user) RETURNING id""")
			.param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId, java.sql.Types.BIGINT)
			.param("srf", srfFileId, java.sql.Types.BIGINT).param("remarks", c.remarks())
			.param("user", user.id())
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", "becq_authorisation", id, details(c, form, fileId, srfFileId));
		return get(id);
	}

	@Transactional
	public Authorisation update(long id, AuthorisationForm form, MultipartFile file, MultipartFile srfFile,
			SessionUser user) {
		lock(id);
		Authorisation existing = get(id);
		Clean c = validate(form);
		Long fileId = file != null && !file.isEmpty() ? upload(file, user) : existing.fileId();
		Long srfFileId = srfFile != null && !srfFile.isEmpty() ? upload(srfFile, user) : existing.srfFileId();
		jdbc.sql("""
				UPDATE becq_authorisation SET authorisation_type = :type, certificate_no = :no, valid_from = :from,
				       valid_until = :until, file_id = :file, srf_file_id = :srf, remarks = :remarks, updated_by = :user,
				       updated_at = now()
				WHERE id = :id""")
			.param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId, java.sql.Types.BIGINT)
			.param("srf", srfFileId, java.sql.Types.BIGINT).param("remarks", c.remarks())
			.param("user", user.id()).param("id", id)
			.update();
		if (existing.fileId() != null && !existing.fileId().equals(fileId)) {
			files.delete(existing.fileId());
		}
		if (existing.srfFileId() != null && !existing.srfFileId().equals(srfFileId)) {
			files.delete(existing.srfFileId());
		}
		audit.record(user.id(), "UPDATED", "becq_authorisation", id, details(c, form, fileId, srfFileId));
		return get(id);
	}

	private static Long fileOf(Authorisation a, Slot slot) {
		return slot == Slot.SRF ? a.srfFileId() : a.fileId();
	}

	private static String nameOf(Authorisation a, Slot slot) {
		return slot == Slot.SRF ? a.srfFileName() : a.fileName();
	}

	/** Puts a file in one of the record's two places, replacing the one it had. */
	@Transactional
	public Authorisation attachFile(long id, Slot slot, MultipartFile file, SessionUser user) {
		lock(id);
		Authorisation before = get(id);
		if (file == null || file.isEmpty()) {
			throw ComplianceException.invalid("file", "Choose a file");
		}
		long fileId = files.store(file, "becq_authorisation", user).id();
		setFile(id, slot, fileId, user);
		if (fileOf(before, slot) != null) {
			files.delete(fileOf(before, slot));
		}
		audit.record(user.id(), "FILE_ATTACHED", "becq_authorisation", id, Map.of("slot", slot.name(), "fileId", fileId));
		return get(id);
	}

	/** Deletes only the file; the record stays. */
	@Transactional
	public Authorisation removeFile(long id, Slot slot, SessionUser user) {
		lock(id);
		Authorisation before = get(id);
		if (fileOf(before, slot) == null) {
			throw ComplianceException.invalid(null, "There is no file to delete");
		}
		setFile(id, slot, null, user);
		files.delete(fileOf(before, slot));
		audit.record(user.id(), "FILE_DELETED", "becq_authorisation", id,
				Map.of("slot", slot.name(), "fileName", nameOf(before, slot)));
		return get(id);
	}

	/** Makes a second change to the same record wait for this one, so it sees the result (or "not found"). */
	private void lock(long id) {
		jdbc.sql("SELECT id FROM becq_authorisation WHERE id = :id FOR UPDATE").param("id", id).query(Long.class).optional()
			.orElseThrow(() -> ComplianceException.notFound("Certificate"));
	}

	private void setFile(long id, Slot slot, Long fileId, SessionUser user) {
		jdbc.sql("UPDATE becq_authorisation SET " + slot.column + " = :file, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("file", fileId, java.sql.Types.BIGINT).param("user", user.id()).param("id", id).update();
	}

	/** Removes the certificate and its file. The audit log keeps what was deleted. */
	@Transactional
	public void delete(long id, SessionUser user) {
		lock(id);
		Authorisation a = get(id);
		jdbc.sql("DELETE FROM becq_authorisation WHERE id = :id").param("id", id).update();
		if (a.fileId() != null) {
			files.delete(a.fileId());
		}
		if (a.srfFileId() != null) {
			files.delete(a.srfFileId());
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

	private static Map<String, Object> details(Clean c, AuthorisationForm f, Long fileId, Long srfFileId) {
		Map<String, Object> d = new LinkedHashMap<>();
		d.put("type", c.type());
		d.put("no", c.no());
		d.put("validFrom", f.validFrom().toString());
		d.put("validUntil", f.validUntil().toString());
		d.put("fileId", fileId);
		d.put("srfFileId", srfFileId);
		return d;
	}
}
