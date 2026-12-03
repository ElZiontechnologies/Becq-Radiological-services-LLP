package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.common.ValidityStatus;
import com.becq.qamanager.compliance.files.FileStorageService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** CO-01: BECQ's own AERB authorisations. Alerts start 60 days before expiry. */
@Service
public class AuthorisationService {

	public static final int ALERT_DAYS = 60;
	/** The equipment types a certificate can be for. Same codes as the Equipment Register. */
	static final List<String> TYPES = List.of("FIXED_RADIOGRAPHY", "MOBILE_PORTABLE_RADIOGRAPHY", "C_ARM", "CATH_LAB",
			"MAMMOGRAPHY", "IOPA", "OPG", "CBCT", "BMD");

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

	public List<Authorisation> list(boolean includeInactive) {
		LocalDate now = today.date();
		return jdbc.sql("""
				SELECT a.id, a.authorisation_type, a.certificate_no, a.valid_from, a.valid_until, a.file_id,
				       f.original_name, a.remarks, a.active
				FROM becq_authorisation a LEFT JOIN stored_file f ON f.id = a.file_id
				WHERE a.active OR :all
				ORDER BY a.active DESC, a.valid_until""")
			.param("all", includeInactive)
			.query((rs, n) -> {
				LocalDate until = rs.getObject("valid_until", LocalDate.class);
				return new Authorisation(rs.getLong("id"), rs.getString("authorisation_type"),
						rs.getString("certificate_no"), rs.getObject("valid_from", LocalDate.class), until,
						rs.getObject("file_id", Long.class), rs.getString("original_name"), rs.getString("remarks"),
						rs.getBoolean("active"), ValidityStatus.of(until, now, ALERT_DAYS),
						ChronoUnit.DAYS.between(now, until));
			})
			.list();
	}

	public Authorisation get(long id) {
		return list(true).stream().filter(a -> a.id() == id).findFirst()
			.orElseThrow(() -> ComplianceException.notFound("Authorisation"));
	}

	@Transactional
	public Authorisation create(AuthorisationForm form, MultipartFile file, SessionUser user) {
		Clean c = validate(form);
		Long fileId = upload(file, user);
		long id = jdbc.sql("""
				INSERT INTO becq_authorisation (authorisation_type, certificate_no, valid_from, valid_until, file_id,
				                                remarks, created_by, updated_by)
				VALUES (:type, :no, :from, :until, :file, :remarks, :user, :user) RETURNING id""")
			.param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId).param("remarks", c.remarks())
			.param("user", user.id())
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", "becq_authorisation", id, details(c, form, fileId));
		return get(id);
	}

	@Transactional
	public Authorisation update(long id, AuthorisationForm form, MultipartFile file, SessionUser user) {
		Authorisation existing = get(id);
		if (!existing.active()) {
			throw ComplianceException.invalid(null, "Reactivate this authorisation before editing it");
		}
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
		audit.record(user.id(), "UPDATED", "becq_authorisation", id, details(c, form, fileId));
		return get(id);
	}

	@Transactional
	public Authorisation setActive(long id, boolean active, SessionUser user) {
		get(id);
		jdbc.sql("UPDATE becq_authorisation SET active = :a, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("a", active).param("user", user.id()).param("id", id).update();
		audit.record(user.id(), active ? "REACTIVATED" : "DEACTIVATED", "becq_authorisation", id, null);
		return get(id);
	}

	/** Active authorisations that are expiring or expired, for alerts and the Compliance Home. */
	public List<Authorisation> alerts() {
		return list(false).stream().filter(a -> a.status() != ValidityStatus.VALID).toList();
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
		if (no.length() > 60) {
			throw ComplianceException.invalid("certificateNo", "Use at most 60 characters");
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

	private static Map<String, Object> details(Clean c, AuthorisationForm f, Long fileId) {
		Map<String, Object> d = new LinkedHashMap<>();
		d.put("type", c.type());
		d.put("no", c.no());
		d.put("validFrom", f.validFrom().toString());
		d.put("validUntil", f.validUntil().toString());
		d.put("fileId", fileId);
		return d;
	}
}
