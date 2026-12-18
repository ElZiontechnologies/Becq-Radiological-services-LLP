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

	/** A ULR number is longer than a certificate number typed by hand; the column holds 60. */
	static final int MAX_ULR_LENGTH = 60;

	private static final String FROM = """
			FROM becq_authorisation a
			LEFT JOIN stored_file f ON f.id = a.file_id
			LEFT JOIN stored_file sf ON sf.id = a.srf_file_id
			LEFT JOIN client c ON c.id = a.client_id
			LEFT JOIN equipment e ON e.id = a.equipment_id
			""";

	private static final String SELECT = """
			SELECT a.id, a.authorisation_type, a.certificate_no, a.valid_from, a.valid_until, a.file_id,
			       f.original_name, a.srf_file_id, sf.original_name AS srf_name, a.remarks,
			       a.client_id, c.name AS client_name, a.equipment_id,
			       concat_ws(' · ', nullif(concat_ws(' ', e.make, e.model), ''), 'S/N ' || e.serial_no) AS machine,
			       a.request_item_id, a.srf_no, a.ulr_no,
			       (SELECT r.id FROM qa_report r WHERE r.status = 'ISSUED'
			         AND upper(r.ulr) = upper(coalesce(a.ulr_no, a.certificate_no)) ORDER BY r.version DESC LIMIT 1) AS report_id
			""" + FROM;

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

	/** The certificates, or those whose number, type, remarks, hospital or SRF number contain the search text. */
	public Paged<Authorisation> list(int wanted, String search) {
		String where = " WHERE (:all OR a.certificate_no ILIKE :like OR replace(a.authorisation_type, '_', ' ') ILIKE :like"
				+ " OR coalesce(a.remarks, '') ILIKE :like OR coalesce(c.name, '') ILIKE :like"
				+ " OR coalesce(a.srf_no, '') ILIKE :like OR coalesce(e.serial_no, '') ILIKE :like)";
		long total = jdbc.sql("SELECT count(*) " + FROM + where)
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
				ChronoUnit.DAYS.between(now, until), rs.getObject("client_id", Long.class), rs.getString("client_name"),
				rs.getObject("equipment_id", Long.class), rs.getString("machine"),
				rs.getObject("request_item_id", Long.class), rs.getString("srf_no"), rs.getString("ulr_no"), rs.getObject("report_id", Long.class));
	}

	/** A certificate without a machine, as the form was before V37. */
	public Authorisation create(AuthorisationForm form, MultipartFile file, MultipartFile srfFile, SessionUser user) {
		return create(form, null, file, srfFile, user);
	}

	/**
	 * A new certificate. With a link it is for one machine: the hospital, machine and ULR are checked against each
	 * other here, the machine's type is the certificate's type and the ULR number is its number.
	 */
	@Transactional
	public Authorisation create(AuthorisationForm form, AuthorisationLink link, MultipartFile file, MultipartFile srfFile,
			SessionUser user) {
		Picked picked = link != null && link.present() ? pick(link) : null;
		Clean c = picked == null ? validate(form)
				: validate(new AuthorisationForm(picked.modality(), picked.ulrNo(), form.validFrom(), form.validUntil(),
						form.remarks()), MAX_ULR_LENGTH);
		if (picked != null && form.authorisationType() != null && !form.authorisationType().isBlank()
				&& !picked.modality().equals(form.authorisationType().strip())) {
			throw ComplianceException.invalid("authorisationType", "The machine is not of this type. Choose the machine again");
		}
		if (jdbc.sql("SELECT count(*) FROM becq_authorisation WHERE upper(certificate_no) = upper(:no)")
			.param("no", c.no()).query(Long.class).single() > 0) {
			throw ComplianceException.invalid(picked == null ? "certificateNo" : "requestItemId",
					picked == null ? "There is already a certificate with this number"
							: "A certificate is already saved for ULR " + c.no());
		}
		Long fileId = upload(file, user);
		Long srfFileId = upload(srfFile, user);
		long id = jdbc.sql("""
				INSERT INTO becq_authorisation (authorisation_type, certificate_no, valid_from, valid_until, file_id,
				                                srf_file_id, remarks, client_id, equipment_id, request_item_id, srf_no,
				                                ulr_no, created_by, updated_by)
				VALUES (:type, :no, :from, :until, :file, :srf, :remarks, :client, :equipment, :item, :srfNo, :ulr,
				        :user, :user) RETURNING id""")
			.param("type", c.type()).param("no", c.no()).param("from", form.validFrom())
			.param("until", form.validUntil()).param("file", fileId, java.sql.Types.BIGINT)
			.param("srf", srfFileId, java.sql.Types.BIGINT).param("remarks", c.remarks())
			.param("client", picked == null ? null : picked.clientId(), java.sql.Types.BIGINT)
			.param("equipment", picked == null ? null : picked.equipmentId(), java.sql.Types.BIGINT)
			.param("item", picked == null ? null : picked.requestItemId(), java.sql.Types.BIGINT)
			.param("srfNo", picked == null ? null : picked.srfNo(), java.sql.Types.VARCHAR)
			.param("ulr", picked == null ? null : picked.ulrNo(), java.sql.Types.VARCHAR)
			.param("user", user.id())
			.query(Long.class).single();
		Map<String, Object> d = details(c, form, fileId, srfFileId);
		if (picked != null) {
			d.put("clientId", picked.clientId());
			d.put("equipmentId", picked.equipmentId());
			d.put("requestItemId", picked.requestItemId());
			d.put("srfNo", picked.srfNo());
			d.put("ulrNo", picked.ulrNo());
		}
		audit.record(user.id(), "CREATED", "becq_authorisation", id, d);
		return get(id);
	}

	/** The hospital, machine and ULR of a new certificate, as they are in the database now. */
	record Picked(long clientId, long equipmentId, long requestItemId, String modality, String srfNo, String ulrNo) {
	}

	/**
	 * Checks that the machine belongs to the hospital, that the ULR is that machine's, on a request that was not
	 * cancelled, and that it is still open (its next QA date has not passed). Locks the request item so two saves
	 * for the same ULR wait for each other.
	 */
	private Picked pick(AuthorisationLink link) {
		if (link.clientId() == null) {
			throw ComplianceException.invalid("clientId", "Choose the hospital");
		}
		if (link.equipmentId() == null) {
			throw ComplianceException.invalid("equipmentId", "Choose the machine");
		}
		if (link.requestItemId() == null) {
			throw ComplianceException.invalid("requestItemId", "This machine has no open ULR");
		}
		Map<String, Object> row = jdbc.sql("""
				SELECT e.client_id, e.modality, e.status AS equipment_status, i.equipment_id, i.ulr_no,
				       i.next_due_date, i.item_status, r.status AS request_status, r.request_no, cl.srf_no
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				JOIN equipment e ON e.id = i.equipment_id
				JOIN client cl ON cl.id = e.client_id
				WHERE i.id = :item
				FOR UPDATE OF i""")
			.param("item", link.requestItemId())
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("clientId", rs.getLong("client_id"));
				m.put("equipmentId", rs.getLong("equipment_id"));
				m.put("modality", rs.getString("modality"));
				m.put("equipmentStatus", rs.getString("equipment_status"));
				m.put("ulrNo", rs.getString("ulr_no"));
				m.put("nextDue", rs.getObject("next_due_date", LocalDate.class));
				m.put("itemStatus", rs.getString("item_status"));
				m.put("requestStatus", rs.getString("request_status"));
				m.put("requestNo", rs.getString("request_no"));
				m.put("clientSrf", rs.getString("srf_no"));
				return m;
			})
			.optional()
			.orElseThrow(() -> ComplianceException.invalid("requestItemId", "This ULR was not found. Choose the machine again"));
		if (!link.equipmentId().equals(row.get("equipmentId"))) {
			throw ComplianceException.invalid("requestItemId", "This ULR is not for the chosen machine. Choose the machine again");
		}
		if (!link.clientId().equals(row.get("clientId"))) {
			throw ComplianceException.invalid("equipmentId", "This machine is not at the chosen hospital. Choose the machine again");
		}
		if ("DECOMMISSIONED".equals(row.get("equipmentStatus"))) {
			throw ComplianceException.invalid("equipmentId", "This machine is decommissioned");
		}
		String ulr = trim((String) row.get("ulrNo"));
		LocalDate nextDue = (LocalDate) row.get("nextDue");
		if (ulr == null || "CANCELLED".equals(row.get("requestStatus")) || "NOT_TESTED".equals(row.get("itemStatus"))) {
			throw ComplianceException.invalid("requestItemId", "This machine has no open ULR");
		}
		if (nextDue != null && nextDue.isBefore(today.date())) {
			throw ComplianceException.invalid("requestItemId", "ULR " + ulr + " expired on " + nextDue + ". Choose an open ULR");
		}
		String srfNo = trim((String) row.get("requestNo"));
		if (srfNo == null) {
			srfNo = trim((String) row.get("clientSrf"));
		}
		return new Picked(link.clientId(), link.equipmentId(), link.requestItemId(), (String) row.get("modality"), srfNo,
				ulr);
	}

	/**
	 * Saves the dates, remarks and files. A certificate for a machine keeps its type, number (the ULR), hospital and
	 * machine; one without a machine can change them as before.
	 */
	@Transactional
	public Authorisation update(long id, AuthorisationForm form, MultipartFile file, MultipartFile srfFile,
			SessionUser user) {
		lock(id);
		Authorisation existing = get(id);
		Clean c = existing.forMachine()
				? validate(new AuthorisationForm(existing.authorisationType(), existing.certificateNo(), form.validFrom(),
						form.validUntil(), form.remarks()), MAX_ULR_LENGTH)
				: validate(form);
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
		return validate(f, MAX_NUMBER_LENGTH);
	}

	private static Clean validate(AuthorisationForm f, int maxNumberLength) {
		String type = trim(f.authorisationType());
		String no = trim(f.certificateNo());
		String remarks = trim(f.remarks());
		if (type == null || !TYPES.contains(type)) {
			throw ComplianceException.invalid("authorisationType", "Choose the type");
		}
		if (no == null) {
			throw ComplianceException.invalid("certificateNo", "Enter the certificate number");
		}
		if (no.length() > maxNumberLength) {
			throw ComplianceException.invalid("certificateNo", "Use at most " + maxNumberLength + " characters");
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
