package com.becq.qamanager.srf;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Paging;
import com.becq.qamanager.crm.common.Today;
import com.becq.qamanager.crm.equipment.DueCalculator;
import com.becq.qamanager.crm.service.ClientSrf;
import com.becq.qamanager.settings.AppModule;
import com.becq.qamanager.settings.PermissionAction;
import com.becq.qamanager.settings.PermissionService;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service Requests (SRF): the office fills them. Until its signed copy is under review, approved or the form is
 * cancelled it can be corrected; a corrected one is a draft again, of a new revision, and has to be mailed again.
 * The check of the signed copy is in {@link SrfApproval}.
 */
@Service
public class SrfService {

	private static final Set<String> EDIT = Set.of("ADMIN", "TECHNICAL_MANAGER", "ACCOUNTS");
	private static final Set<String> READ = Set.of("ADMIN", "TECHNICAL_MANAGER", "ACCOUNTS", "VIEWER");
	static final Pattern EMAIL = Pattern.compile("[^@\\s,;]+@[^@\\s,;]+\\.[^@\\s,;]+");
	private static final Set<String> SENDABLE = Set.of("DRAFT", "SENT", "RECEIVED", "RETURNED");
	private static final List<String> CAPABILITIES = List.of("AERB_APPROVAL", "QA_DXE", "NABL_SCOPE",
			"COMPETENT_PERSON", "SUITABLE_EQUIPMENT", "ONSITE_TESTING");
	private static final Map<String, String> CAPABILITY_NAMES = Map.of("AERB_APPROVAL", "AERB approval", "QA_DXE",
			"Person with QA-DXE", "NABL_SCOPE", "NABL scope", "COMPETENT_PERSON", "Competent person", "SUITABLE_EQUIPMENT",
			"Suitable equipment", "ONSITE_TESTING", "Testing at the customer's location");

	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final Today today;
	private final ClientSrf clientSrf;
	private final PermissionService permissions;

	public SrfService(JdbcClient jdbc, CrmAudit audit, Today today, ClientSrf clientSrf,
			PermissionService permissions) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.today = today;
		this.clientSrf = clientSrf;
		this.permissions = permissions;
	}

	public Map<String, Object> list(String q, String status, int page, SessionUser user) {
		require(user, READ);
		Map<String, Object> result = Paging.of(page, 500).run((p) -> jdbc.sql("""
				SELECT id, srf_no AS "srfNo", srf_date AS "srfDate", requester_name AS "requesterName",
				       site_name AS "siteName", status, count(*) OVER () AS total
				FROM srf
				WHERE (CAST(:status AS text) IS NULL OR status = :status)
				  AND (CAST(:q AS text) IS NULL OR lower(srf_no) LIKE :q OR lower(requester_name) LIKE :q
				       OR lower(site_name) LIKE :q)
				ORDER BY srf_date DESC, id DESC LIMIT :limit OFFSET :offset""")
			.param("status", Checks.blankToNull(status))
			.param("q", Checks.like(q))
			.param("limit", p.limit())
			.param("offset", p.offset())
			.query(JsonRow.MAPPER)
			.list());
		result.put("canEdit", Access.has(user, EDIT));
		return result;
	}

	public Map<String, Object> defaults(SessionUser user) {
		require(user, EDIT);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("srfNo", nextNumber());
		result.put("srfDate", today.date().toString());
		result.put("canNumber", "ADMIN".equals(user.role()));
		jdbc.sql("SELECT id, conformity_text, decision_rule FROM srf ORDER BY id DESC LIMIT 1")
			.query((rs, n) -> {
				result.put("conformityText", rs.getString("conformity_text"));
				result.put("decisionRule", rs.getString("decision_rule"));
				// Capability is confirmed afresh on every SRF, so nothing is carried over.
				return true;
			})
			.optional();
		return result;
	}

	/** The number a hospital's SRF carries, or will be given when it is saved. */
	public Map<String, Object> numberFor(long clientId, SessionUser user) {
		require(user, EDIT);
		return Map.of("srfNo", clientSrf.preview(clientId, today.date()));
	}

	public Map<String, Object> get(long id, SessionUser user) {
		require(user, READ);
		Map<String, Object> srf = jdbc.sql("""
				SELECT s.id, s.srf_no AS "srfNo", s.srf_date AS "srfDate", s.requester_name AS "requesterName",
				       s.requester_address AS "requesterAddress", s.site_name AS "siteName", s.site_address AS "siteAddress",
				       s.emails, s.client_id AS "clientId", s.conformity_text AS "conformityText", s.decision_rule AS "decisionRule",
				       s.status, s.version, s.revision, s.return_reason AS "returnReason",
				       rv.full_name AS "reviewedBy", s.reviewed_at AS "reviewedAt",
				       ap.full_name AS "approvedBy", s.approved_at AS "approvedAt",
				       s.request_id AS "requestId", r.request_no AS "requestNo"
				FROM srf s
				LEFT JOIN app_user rv ON rv.id = s.reviewed_by
				LEFT JOIN app_user ap ON ap.id = s.approved_by
				LEFT JOIN service_request r ON r.id = s.request_id
				WHERE s.id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("SRF not found"));
		srf.put("equipment", jdbc.sql("""
				SELECT type, make, model, serial_no AS "serialNo", qa_frequency AS "qaFrequency", remarks
				FROM srf_equipment WHERE srf_id = :id ORDER BY sort_order""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		srf.put("capability", capabilities(id));
		srf.put("replies", jdbc.sql("""
				SELECT f.id, f.file_name AS "fileName", f.from_email AS "from", f.received_at AS "receivedAt", f.rejected,
				       f.revision, f.uploaded_by IS NOT NULL AS "uploaded",
				       (NOT f.rejected AND f.revision IS NOT DISTINCT FROM s.revision) AS "current"
				FROM srf_reply_file f JOIN srf s ON s.id = f.srf_id
				WHERE f.srf_id = :id ORDER BY f.received_at DESC, f.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		srf.put("history", jdbc.sql("""
				SELECT a.action, u.full_name AS "by", a.created_at AS "at", a.details ->> 'reason' AS "reason",
				       a.details ->> 'requestNo' AS "requestNo"
				FROM crm_audit a LEFT JOIN app_user u ON u.id = a.user_id
				WHERE a.entity = 'SRF' AND a.entity_id = :id
				ORDER BY a.created_at DESC, a.id DESC LIMIT 100""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		Object status = srf.get("status");
		boolean approver = mayApprove(user);
		srf.put("canUpload", Access.has(user, EDIT) && SrfApproval.AWAITING_SIGNATURE.contains(status));
		srf.put("canReview", approver && "RECEIVED".equals(status));
		srf.put("canApprove", approver && ("RECEIVED".equals(status) || "UNDER_REVIEW".equals(status)));
		srf.put("canReturn", approver && ("RECEIVED".equals(status) || "UNDER_REVIEW".equals(status)));
		srf.put("canEdit", Access.has(user, EDIT) && SENDABLE.contains(status));
		srf.put("canCancel", Access.has(user, EDIT) && (SENDABLE.contains(status) || "UNDER_REVIEW".equals(status)));
		srf.put("canDelete", Access.has(user, EDIT) && "CANCELLED".equals(srf.get("status")));
		srf.put("canSend", Access.has(user, EDIT) && SENDABLE.contains(srf.get("status")));
		return srf;
	}

	/** For a form raised by mistake: it stays on record, and no reply is awaited for it. */
	@Transactional
	public Map<String, Object> cancel(long id, SessionUser user) {
		require(user, EDIT);
		int changed = jdbc.sql("""
				UPDATE srf SET status = 'CANCELLED', version = version + 1, updated_at = now()
				WHERE id = :id AND status IN ('DRAFT', 'SENT', 'RECEIVED', 'UNDER_REVIEW', 'RETURNED')""").param("id", id).update();
		if (changed == 0) {
			throw ApiException.conflict(null, "This SRF can no longer be cancelled");
		}
		audit.record(user, "CANCEL", "SRF", id, Map.of("status", "CANCELLED"));
		return Map.of("id", id);
	}

	/** Removes a cancelled form with its machines and any files received for it; the audit keeps its number. */
	@Transactional
	public Map<String, Object> delete(long id, SessionUser user) {
		require(user, EDIT);
		// Its rows go first; received files go with the form itself.
		for (String table : List.of("srf_equipment", "srf_capability")) {
			jdbc.sql("DELETE FROM " + table + " WHERE srf_id IN (SELECT id FROM srf WHERE id = :id AND status = 'CANCELLED')")
				.param("id", id)
				.update();
		}
		String number = jdbc.sql("DELETE FROM srf WHERE id = :id AND status = 'CANCELLED' RETURNING srf_no")
			.param("id", id)
			.query(String.class)
			.optional()
			.orElseThrow(() -> ApiException.conflict(null, "Only a cancelled SRF can be deleted"));
		audit.record(user, "DELETE", "SRF", id, Map.of("srfNo", number));
		return Map.of("id", id);
	}

	void requireEdit(SessionUser user) {
		require(user, EDIT);
	}

	/** Who may review, approve and return: an SRF role with Approve on Service Request in the permission matrix. */
	boolean mayApprove(SessionUser user) {
		return Access.has(user, EDIT) && permissions.has(user, AppModule.SRF, PermissionAction.APPROVE);
	}

	/** The SRF, if this user may mail it now. A sent one may be sent again. */
	Map<String, Object> sendable(long id, SessionUser user) {
		require(user, EDIT);
		Map<String, Object> srf = get(id, user);
		if (!SENDABLE.contains(srf.get("status"))) {
			throw ApiException.conflict(null, "This SRF can no longer be sent");
		}
		requireCapability(id);
		return srf;
	}

	/**
	 * Every line of the capability checklist is confirmed on purpose: ticked, or left unticked with a remark saying
	 * why. Nothing is taken as confirmed by default.
	 */
	void requireCapability(long id) {
		Set<Object> confirmed = new HashSet<>();
		for (Map<String, Object> c : capabilities(id)) {
			if (Boolean.TRUE.equals(c.get("yes")) || Checks.blankToNull((String) c.get("remark")) != null) {
				confirmed.add(c.get("item"));
			}
		}
		List<String> open = CAPABILITIES.stream().filter(item -> !confirmed.contains(item)).map(CAPABILITY_NAMES::get).toList();
		if (!open.isEmpty()) {
			throw ApiException.invalid("capability", "Tick these capabilities or give a remark: " + String.join(", ", open));
		}
	}

	@Transactional
	public Map<String, Object> create(SrfForm form, SessionUser user) {
		require(user, EDIT);
		Checked c = check(form);
		requireRecentDate(c.date(), null);
		// Two forms saved at once must not take the same number.
		jdbc.sql("LOCK TABLE srf IN EXCLUSIVE MODE").update();
		String number;
		if (form.clientId() != null) {
			number = hospitalNumber(form.clientId(), c.date());
		}
		else {
			String chosen = "ADMIN".equals(user.role()) ? Checks.text(form.srfNo(), 30, "srfNo", "SRF No.") : null;
			number = chosen != null ? chosen : nextNumber();
			requireFreeNumber(number);
		}
		long id = c.bind(jdbc.sql("""
				INSERT INTO srf (srf_no, srf_date, requester_name, requester_address, site_name, site_address, emails,
				                 conformity_text, decision_rule, created_by, client_id)
				VALUES (:no, :date, :requesterName, :requesterAddress, :siteName, :siteAddress, :emails,
				        :conformity, :rule, :by, :client)
				RETURNING id"""))
			.param("no", number)
			.param("by", user.id())
			.param("client", form.clientId())
			.query(Long.class)
			.single();
		writeRows(id, c);
		audit.record(user, "CREATE", "SRF", id, Map.of("srfNo", number));
		return Map.of("id", id, "srfNo", number);
	}

	@Transactional
	public Map<String, Object> update(long id, SrfForm form, SessionUser user) {
		require(user, EDIT);
		Checked c = check(form);
		requireRecentDate(c.date(), jdbc.sql("SELECT srf_date FROM srf WHERE id = :id").param("id", id)
			.query(LocalDate.class).optional().orElse(null));
		int changed = c.bind(jdbc.sql("""
				UPDATE srf SET srf_date = :date, requester_name = :requesterName,
				       requester_address = :requesterAddress, site_name = :siteName, site_address = :siteAddress,
				       emails = :emails, conformity_text = :conformity, decision_rule = :rule, status = 'DRAFT',
				       version = version + 1, revision = revision + 1, updated_at = now()
				WHERE id = :id AND version = :version AND status IN ('DRAFT', 'SENT', 'RECEIVED', 'RETURNED')"""))
			.param("id", id)
			.param("version", form.version() == null ? 0 : form.version())
			.update();
		if (changed == 0) {
			throw ApiException.conflict(null, "This SRF changed or can no longer be edited. Open it again");
		}
		jdbc.sql("DELETE FROM srf_equipment WHERE srf_id = :id").param("id", id).update();
		jdbc.sql("DELETE FROM srf_capability WHERE srf_id = :id").param("id", id).update();
		writeRows(id, c);
		// A draft moved to another hospital takes that hospital's number.
		if (form.clientId() != null) {
			jdbc.sql("UPDATE srf SET client_id = :client, srf_no = :no WHERE id = :id")
				.param("client", form.clientId())
				.param("no", hospitalNumber(form.clientId(), c.date()))
				.param("id", id)
				.update();
		}
		String number = jdbc.sql("SELECT srf_no FROM srf WHERE id = :id").param("id", id).query(String.class).single();
		audit.record(user, "UPDATE", "SRF", id, Map.of("srfNo", number));
		return Map.of("id", id, "srfNo", number);
	}

	private record Checked(LocalDate date, String requesterName, String requesterAddress, String siteName,
			String siteAddress, String emails, String conformity, String rule, List<SrfForm.Equipment> equipment,
			List<SrfForm.Capability> capability) {

		JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql) {
			return sql.param("date", date)
				.param("requesterName", requesterName)
				.param("requesterAddress", requesterAddress)
				.param("siteName", siteName)
				.param("siteAddress", siteAddress)
				.param("emails", emails)
				.param("conformity", conformity)
				.param("rule", rule);
		}
	}

	/**
	 * The SRF date is the day the request came in, so it is a day of the current month up to today. A date in the
	 * future or in an earlier month is refused. A saved SRF keeps its own date when it is edited, however old.
	 */
	private void requireRecentDate(LocalDate date, LocalDate saved) {
		if (date.equals(saved)) {
			return;
		}
		LocalDate now = today.date();
		if (date.isAfter(now)) {
			throw ApiException.invalid("srfDate", "SRF date can't be after today");
		}
		if (date.isBefore(now.withDayOfMonth(1))) {
			throw ApiException.invalid("srfDate", "SRF date must be in the current month");
		}
	}

	/** The frequency is what the due date of the machine's report follows, so it must be a number of months (1 to 60). */
	private static String qaFrequency(String value) {
		String text = Checks.required(value, 40, "equipment", "QA frequency");
		if (DueCalculator.monthsOf(text).isEmpty()) {
			throw ApiException.invalid("equipment", "QA frequency must be a number of months from 1 to 60, such as 24 Months");
		}
		return text;
	}

	private static Checked check(SrfForm f) {
		if (f.srfDate() == null) {
			throw ApiException.invalid("srfDate", "SRF date is required");
		}
		String emails = Checks.required(f.emails(), 600, "emails", "Client email");
		List<String> addresses = new ArrayList<>();
		for (String part : emails.split("[,;\\s]+")) {
			if (!EMAIL.matcher(part).matches()) {
				throw ApiException.invalid("emails", part + " is not an email address");
			}
			addresses.add(part);
		}
		if (f.equipment() == null || f.equipment().isEmpty() || f.equipment().size() > 50) {
			throw ApiException.invalid("equipment", "Add between 1 and 50 machines");
		}
		Set<String> serials = new HashSet<>();
		List<SrfForm.Equipment> equipment = f.equipment().stream().map((e) -> {
			String serial = Checks.required(e.serialNo(), 80, "equipment", "Serial no.");
			if (!serials.add(Checks.normSerial(serial))) {
				throw ApiException.invalid("equipment", "Serial no. " + serial + " is entered twice");
			}
			String remarks = Checks.text(e.remarks(), 300, "equipment", "Remarks");
			return new SrfForm.Equipment(Checks.required(e.type(), 80, "equipment", "Type of equipment"),
					Checks.required(e.make(), 120, "equipment", "Make"),
					Checks.required(e.model(), 120, "equipment", "Model"), serial,
					qaFrequency(e.qaFrequency()),
					remarks == null ? "NIL" : remarks);
		}).toList();
		Set<String> items = new HashSet<>();
		List<SrfForm.Capability> capability = f.capability() == null ? List.of() : f.capability().stream()
			.filter((c) -> c.item() != null && CAPABILITIES.contains(c.item()) && items.add(c.item()))
			.map((c) -> new SrfForm.Capability(c.item(), Boolean.TRUE.equals(c.yes()),
					Checks.text(c.remark(), 120, "capability", "Remark")))
			.toList();
		return new Checked(f.srfDate(),
				Checks.required(f.requesterName(), 200, "requesterName", "Requester name"),
				Checks.required(f.requesterAddress(), 600, "requesterAddress", "Requester address"),
				Checks.required(f.siteName(), 200, "siteName", "Test site name"),
				Checks.required(f.siteAddress(), 600, "siteAddress", "Test site address"),
				String.join(", ", addresses), Checks.text(f.conformityText(), 1000, "conformityText", "Statement"),
				Checks.text(f.decisionRule(), 1000, "decisionRule", "Decision rule"), equipment, capability);
	}

	private void writeRows(long id, Checked c) {
		int order = 0;
		for (SrfForm.Equipment e : c.equipment()) {
			jdbc.sql("""
					INSERT INTO srf_equipment (srf_id, sort_order, type, make, model, serial_no, qa_frequency, remarks)
					VALUES (:id, :order, :type, :make, :model, :serial, :frequency, :remarks)""")
				.param("id", id)
				.param("order", order++)
				.param("type", e.type())
				.param("make", e.make())
				.param("model", e.model())
				.param("serial", e.serialNo())
				.param("frequency", e.qaFrequency())
				.param("remarks", e.remarks())
				.update();
		}
		for (SrfForm.Capability item : c.capability()) {
			jdbc.sql("INSERT INTO srf_capability (srf_id, item, yes, remark) VALUES (:id, :item, :yes, :remark)")
				.param("id", id)
				.param("item", item.item())
				.param("yes", item.yes())
				.param("remark", item.remark())
				.update();
		}
	}

	private List<Map<String, Object>> capabilities(long id) {
		return jdbc.sql("SELECT item, yes, remark FROM srf_capability WHERE srf_id = :id")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list();
	}

	private String hospitalNumber(long clientId, LocalDate date) {
		if (jdbc.sql("SELECT count(*) FROM client WHERE id = :id").param("id", clientId).query(Integer.class)
			.single() == 0) {
			throw ApiException.invalid("clientId", "That hospital was not found");
		}
		return clientSrf.forClient(clientId, date);
	}

	private String nextNumber() {
		int last = jdbc.sql("""
				SELECT coalesce(max(CAST(substring(upper(number) FROM '^BRS/(?:[0-9]{2}/)?RN/([0-9]{1,8})$') AS int)), 0)
				FROM (SELECT srf_no AS number FROM srf UNION ALL SELECT srf_no FROM client
				      UNION ALL SELECT request_no FROM service_request) used""")
			.query(Integer.class)
			.single();
		return String.format("BRS/%02d/RN/%04d", today.date().getYear() % 100, last + 1);
	}

	private void requireFreeNumber(String number) {
		if (jdbc.sql("SELECT count(*) FROM srf WHERE upper(srf_no) = upper(:no)")
			.param("no", number)
			.query(Integer.class)
			.single() > 0) {
			throw ApiException.invalid("srfNo", number + " is already used");
		}
	}

	private static void require(SessionUser user, Set<String> roles) {
		if (!Access.has(user, roles)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role is not allowed to do this", null);
		}
	}
}
