package com.becq.qamanager.srf;

import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.service.ServiceRequestService;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * The check of a client's signed SRF (PRD M04): once the signed copy is received an approver approves it by hand or
 * returns it with a reason; starting a review (Under review) first is optional. Approving is what creates the pending work: one service request with a QA test line for every machine on
 * the form. Retrying an approval gives back the same request and creates nothing more.
 */
@Service
public class SrfApproval {

	private static final int LARGEST = 10 * 1024 * 1024;

	/** Statuses in which a signed copy may come in, by mail or uploaded by the office. */
	static final List<String> AWAITING_SIGNATURE = List.of("DRAFT", "SENT", "RECEIVED", "RETURNED");

	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final SrfService srfs;
	private final ServiceRequestService requests;

	public SrfApproval(JdbcClient jdbc, CrmAudit audit, SrfService srfs, ServiceRequestService requests) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.srfs = srfs;
		this.requests = requests;
	}

	private void requireApprover(SessionUser user) {
		if (!srfs.mayApprove(user)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role can't approve or return an SRF", null);
		}
	}

	/** The signed copy, given to the office by hand or found outside the inbox check. */
	@Transactional
	public Map<String, Object> upload(long id, MultipartFile file, SessionUser user) {
		srfs.requireEdit(user);
		if (file == null || file.isEmpty()) {
			throw ApiException.invalid("file", "Choose the signed copy");
		}
		if (file.getSize() > LARGEST) {
			throw ApiException.invalid("file", "The file is larger than 10 MB");
		}
		String name = Checks.required(file.getOriginalFilename(), 400, "file", "File name")
			.replaceAll("[\\\\/\\p{Cntrl}]", "_");
		if (name.length() > 200) {
			name = name.substring(name.length() - 200);
		}
		String type = SrfInbox.typeOf(name);
		if (type == null) {
			throw ApiException.invalid("file", "Upload a PDF, Word (.docx) or photo (.png, .jpg)");
		}
		byte[] content;
		try {
			content = file.getBytes();
		}
		catch (IOException ex) {
			throw ApiException.invalid("file", "The file could not be read");
		}
		if (!SrfInbox.holds(type, content)) {
			throw ApiException.invalid("file", "The file is not a real PDF, Word document or photo");
		}
		Current srf = lock(id);
		if (!AWAITING_SIGNATURE.contains(srf.status())) {
			throw ApiException.conflict(null, "This SRF is " + label(srf.status()) + "; no signed copy can be added");
		}
		srfs.requireCapability(id);
		long fileId = jdbc.sql("""
				INSERT INTO srf_reply_file (srf_id, message_id, from_email, file_name, content_type, content, received_at,
				                            revision, uploaded_by)
				VALUES (:srf, :message, :from, :name, :type, :content, now(), :revision, :by)
				RETURNING id""")
			.param("srf", id)
			.param("message", "upload:" + UUID.randomUUID())
			.param("from", user.name() == null ? "Uploaded" : user.name().substring(0, Math.min(200, user.name().length())))
			.param("name", name)
			.param("type", type)
			.param("content", content)
			.param("revision", srf.revision())
			.param("by", user.id())
			.query(Long.class)
			.single();
		jdbc.sql("""
				UPDATE srf SET status = 'RECEIVED', version = version + 1, updated_at = now()
				WHERE id = :id AND status <> 'RECEIVED'""").param("id", id).update();
		audit.record(user, "UPLOAD", "SRF", id, Map.of("file", name, "revision", srf.revision()));
		return Map.of("id", id, "fileId", fileId);
	}

	/** An approver takes up the signed copy. */
	@Transactional
	public Map<String, Object> review(long id, SessionUser user) {
		requireApprover(user);
		Current srf = lock(id);
		if (!"RECEIVED".equals(srf.status())) {
			throw ApiException.conflict(null, "Only a signed copy that was received can be reviewed; this SRF is "
					+ label(srf.status()));
		}
		requireCurrentSignedCopy(id, srf.revision());
		jdbc.sql("""
				UPDATE srf SET status = 'UNDER_REVIEW', reviewed_by = :by, reviewed_at = now(), version = version + 1,
				       updated_at = now()
				WHERE id = :id""").param("by", user.id()).param("id", id).update();
		audit.record(user, "REVIEW", "SRF", id, Map.of("status", "UNDER_REVIEW"));
		return Map.of("id", id);
	}

	/**
	 * Accepts the signed copy and creates the pending work. Every machine on the form must be registered for the
	 * SRF's hospital. A second approval answers with the request the first one made.
	 */
	@Transactional
	public Map<String, Object> approve(long id, SessionUser user) {
		requireApprover(user);
		Current srf = lock(id);
		if ("APPROVED".equals(srf.status())) {
			Map<String, Object> done = new LinkedHashMap<>();
			done.put("id", id);
			done.put("requestId", srf.requestId());
			done.put("requestNo", requestNo(srf.requestId()));
			done.put("alreadyApproved", true);
			return done;
		}
		// Approved by hand once the signed copy is in, with or without a review started first.
		if (!"RECEIVED".equals(srf.status()) && !"UNDER_REVIEW".equals(srf.status())) {
			throw ApiException.conflict(null, "There is no signed copy waiting to be approved; this SRF is "
					+ label(srf.status()));
		}
		requireCurrentSignedCopy(id, srf.revision());
		srfs.requireCapability(id);
		if (srf.clientId() == null) {
			throw ApiException.invalid("clientId", "Choose the hospital on the SRF before approving it");
		}
		List<Long> machines = registeredMachines(id, srf.clientId());
		Map<String, Object> created = requests.createForApprovedSrf(srf.clientId(), srf.date(), machines,
				"From SRF " + srf.number() + " (approved signed copy)", user);
		long requestId = ((Number) created.get("id")).longValue();
		jdbc.sql("""
				UPDATE srf SET status = 'APPROVED', approved_by = :by, approved_at = now(), request_id = :request,
				       reviewed_by = coalesce(reviewed_by, :by), reviewed_at = coalesce(reviewed_at, now()),
				       version = version + 1, updated_at = now()
				WHERE id = :id""").param("by", user.id()).param("request", requestId).param("id", id).update();
		Map<String, Object> details = new LinkedHashMap<>();
		details.put("status", "APPROVED");
		details.put("requestNo", created.get("requestNo"));
		details.put("machines", machines.size());
		details.put("revision", srf.revision());
		audit.record(user, "APPROVE", "SRF", id, details);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("id", id);
		result.put("requestId", requestId);
		result.put("requestNo", created.get("requestNo"));
		result.put("alreadyApproved", false);
		return result;
	}

	/** Sends the SRF back for clarification: the signed copy is marked rejected and the reason kept. */
	@Transactional
	public Map<String, Object> returnForClarification(long id, String rawReason, SessionUser user) {
		requireApprover(user);
		String reason = Checks.reason(rawReason, 5, 500);
		Current srf = lock(id);
		if (!"RECEIVED".equals(srf.status()) && !"UNDER_REVIEW".equals(srf.status())) {
			throw ApiException.conflict(null, "There is no signed copy waiting to be checked; this SRF is "
					+ label(srf.status()));
		}
		jdbc.sql("""
				UPDATE srf SET status = 'RETURNED', return_reason = :reason, version = version + 1, updated_at = now()
				WHERE id = :id""").param("reason", reason).param("id", id).update();
		jdbc.sql("UPDATE srf_reply_file SET rejected = TRUE WHERE srf_id = :id").param("id", id).update();
		audit.record(user, "RETURN", "SRF", id, Map.of("status", "RETURNED", "reason", reason));
		return Map.of("id", id);
	}

	private record Current(String status, int revision, Long clientId, Long requestId, String number,
			LocalDate date) {
	}

	private Current lock(long id) {
		return jdbc.sql("SELECT status, revision, client_id, request_id, srf_no, srf_date FROM srf WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query((rs, n) -> new Current(rs.getString("status"), rs.getInt("revision"),
					(Long) rs.getObject("client_id", Long.class), (Long) rs.getObject("request_id", Long.class),
					rs.getString("srf_no"), rs.getObject("srf_date", LocalDate.class)))
			.optional()
			.orElseThrow(() -> ApiException.notFound("SRF not found"));
	}

	/** A signed copy that is not rejected and answers the form as it stands (PRD: matching form revision). */
	private void requireCurrentSignedCopy(long id, int revision) {
		List<Integer> revisions = jdbc.sql("SELECT revision FROM srf_reply_file WHERE srf_id = :id AND NOT rejected")
			.param("id", id)
			.query((rs, n) -> (Integer) rs.getObject("revision", Integer.class))
			.list();
		if (revisions.isEmpty()) {
			throw ApiException.conflict(null, "There is no signed copy to check");
		}
		if (revisions.stream().noneMatch(r -> r != null && r == revision)) {
			throw ApiException.conflict(null,
					"The signed copy is for an earlier version of this SRF. Send the current form to the client again");
		}
	}

	/** The registered machines of the hospital named by the form's serial numbers, in the form's order. */
	private List<Long> registeredMachines(long id, long clientId) {
		List<String> serials = jdbc.sql("SELECT serial_no FROM srf_equipment WHERE srf_id = :id ORDER BY sort_order")
			.param("id", id)
			.query(String.class)
			.list();
		if (serials.isEmpty()) {
			throw ApiException.invalid("equipment", "The SRF has no machines");
		}
		Map<String, Long> registered = new LinkedHashMap<>();
		Map<String, Boolean> retired = new LinkedHashMap<>();
		jdbc.sql("SELECT id, serial_no, status FROM equipment WHERE client_id = :client")
			.param("client", clientId)
			.query(rs -> {
				String key = Checks.normSerial(rs.getString("serial_no"));
				if ("DECOMMISSIONED".equals(rs.getString("status"))) {
					retired.put(key, true);
				}
				else {
					registered.put(key, rs.getLong("id"));
				}
			});
		List<Long> ids = new ArrayList<>();
		List<String> missing = new ArrayList<>();
		List<String> decommissioned = new ArrayList<>();
		for (String serial : serials) {
			String key = Checks.normSerial(serial);
			Long machine = registered.get(key);
			if (machine != null) {
				ids.add(machine);
			}
			else if (retired.containsKey(key)) {
				decommissioned.add(serial);
			}
			else {
				missing.add(serial);
			}
		}
		if (!missing.isEmpty()) {
			throw ApiException.invalid("equipment", "Register these machines for the hospital first: "
					+ String.join(", ", missing));
		}
		if (!decommissioned.isEmpty()) {
			throw ApiException.invalid("equipment", "These machines are decommissioned: " + String.join(", ", decommissioned)
					+ ". Return the SRF so the form can be corrected");
		}
		return ids;
	}

	private String requestNo(Long requestId) {
		return requestId == null ? null
				: jdbc.sql("SELECT request_no FROM service_request WHERE id = :id")
					.param("id", requestId)
					.query(String.class)
					.optional()
					.orElse(null);
	}

	static String label(String status) {
		return switch (status) {
			case "DRAFT" -> "a draft";
			case "SENT" -> "sent";
			case "RECEIVED" -> "signed copy received";
			case "UNDER_REVIEW" -> "under review";
			case "APPROVED" -> "approved";
			case "RETURNED" -> "returned";
			case "CANCELLED" -> "cancelled";
			default -> status.toLowerCase(Locale.ROOT);
		};
	}
}
