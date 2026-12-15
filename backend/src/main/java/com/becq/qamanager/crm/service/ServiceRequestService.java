package com.becq.qamanager.crm.service;

import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.common.Settings;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Paging;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.SharedSql;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service requests and their status. The Scheduler and QA & Reports modules move a request forward only through the
 * mark… methods, inside their own transaction; they check who may do so.
 */
@Service
public class ServiceRequestService {

	private static final int MAX_ROWS = 500;
	private static final int MAX_MACHINES = 200;
	private static final String QA_TEST = "QA_TEST";
	private static final Set<String> TYPES = Set.of(QA_TEST, "RADIATION_SURVEY", "OTHER");
	private static final Set<String> PRIORITIES = Set.of("NORMAL", "URGENT");

	private static final String SUMMARY_COLUMNS = """
			r.id, r.request_no AS "requestNo", r.request_date AS "requestDate", r.client_id AS "clientId",
			r.priority, r.status, r.visit_date AS "visitDate", r.visit_engineer AS "engineer",
			r.completed_at AS "completedAt", (CAST(:today AS date) - r.request_date) AS "daysOpen",
			""" + SharedSql.STUCK + """
			AS "stuck",
			""";

	private final Settings settings;
	private final JdbcClient jdbc;
	private final ClientSrf srf;
	private final CrmAudit audit;
	private final QaDates dates;
	private final ClientService clients;

	public ServiceRequestService(JdbcClient jdbc, ClientSrf srf, CrmAudit audit, QaDates dates,
			ClientService clients, Settings settings) {
		this.settings = settings;
		this.jdbc = jdbc;
		this.srf = srf;
		this.audit = audit;
		this.dates = dates;
		this.clients = clients;
	}

	/* ---------- Reading ---------- */

	/** {@code board}: open requests and those completed in the last 30 days, for the board. */
	public Map<String, Object> list(String status, Long clientId, LocalDate from, LocalDate to, String q, Integer page,
			boolean board) {
		Checks.date(from, "from", "From");
		Checks.date(to, "to", "To");
		return Paging.of(page, MAX_ROWS).run(p -> dates.bind(jdbc.sql("SELECT " + SUMMARY_COLUMNS + """
				       c.name AS "clientName", c.city AS "clientCity",
				       i.machines AS "machines", i.done AS "machinesDone", i.ulrs AS "ulrNos", i.next_due AS "nextDueDate",
				       CASE WHEN i.next_due IS NULL THEN 'NO_QA'
				            WHEN i.next_due < :today THEN 'OVERDUE'
				            WHEN i.next_due <= :soon THEN 'DUE_SOON'
				            ELSE 'VALID' END AS "dueStatus",
				       (i.next_due - CAST(:today AS date)) AS "daysLeft", count(*) OVER () AS total
				FROM service_request r
				JOIN client c ON c.id = r.client_id
				-- ULR numbers issued on this request, and the soonest next QA among its machines still in use.
				JOIN LATERAL (SELECT count(*) AS machines,
				                     count(*) FILTER (WHERE si.item_status IN ('REPORT_ISSUED', 'NOT_TESTED')) AS done,
				                     string_agg(si.ulr_no, ', ' ORDER BY si.ulr_no) FILTER (WHERE si.ulr_no IS NOT NULL) AS ulrs,
				                     min(e.next_due_date) FILTER (WHERE e.status <> 'DECOMMISSIONED') AS next_due
				              FROM service_request_item si
				              JOIN equipment e ON e.id = si.equipment_id
				              WHERE si.request_id = r.id) i ON TRUE
				WHERE (CAST(:status AS text) IS NULL OR r.status = :status)
				  AND (CAST(:clientId AS bigint) IS NULL OR r.client_id = :clientId)
				  AND (CAST(:fromDate AS date) IS NULL OR r.request_date >= :fromDate)
				  AND (CAST(:toDate AS date) IS NULL OR r.request_date <= :toDate)
				  AND (CAST(:q AS text) IS NULL OR lower(r.request_no) LIKE :q OR c.name_norm LIKE :q
				       OR EXISTS (SELECT 1 FROM service_request_item u WHERE u.request_id = r.id AND lower(u.ulr_no) LIKE :q))
				  AND (NOT :board OR r.status IN
				""" + SharedSql.OPEN_STATUSES + """
				       OR (r.status = 'COMPLETED' AND r.completed_at >= :boardSince))
				ORDER BY (r.status IN ('COMPLETED', 'CANCELLED')), r.request_date DESC, r.id DESC
				LIMIT :limit OFFSET :offset"""))
			.param("status", Checks.blankToNull(status), Types.VARCHAR)
			.param("clientId", clientId, Types.BIGINT)
			.param("fromDate", from, Types.DATE)
			.param("toDate", to, Types.DATE)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("board", board)
			.param("boardSince", dates.today().minusDays(30))
			.param("limit", p.limit())
			.param("offset", p.offset())
			.query(JsonRow.MAPPER)
			.list());
	}

	/**
	 * The ULR register: one row per machine on a request, with the same filters as {@link #list}. A machine's newest
	 * issued QA report shows the machine's own next due date as its recalibration date, so it always matches the
	 * Equipment Register; an older report (re-tested since) shows the date it set when it was issued.
	 */
	public Map<String, Object> listItems(String status, Long clientId, LocalDate from, LocalDate to, String q,
			Integer page) {
		Checks.date(from, "from", "From");
		Checks.date(to, "to", "To");
		return Paging.of(page, MAX_ROWS).run(p -> dates.bind(jdbc.sql("""
				WITH machine_row AS (
				    SELECT r.id AS request_id, r.request_no, r.request_date, r.status AS request_status, r.client_id,
				           c.name AS client_name, c.city, c.state, i.id, i.service_type, i.item_status, i.ulr_no,
				           i.report_date, i.test_date, i.qa_result, e.id AS equipment_id, e.modality, e.make, e.model,
				           e.serial_no, e.status AS equipment_status,
				           -- A newer QA report issued for the same machine.
				           (i.item_status = 'REPORT_ISSUED' AND EXISTS (
				               SELECT 1 FROM service_request_item n
				               WHERE n.equipment_id = i.equipment_id AND n.service_type = 'QA_TEST'
				                 AND n.item_status = 'REPORT_ISSUED'
				                 AND (coalesce(n.test_date, n.report_date), n.id) > (coalesce(i.test_date, i.report_date), i.id)))
				               AS retested,
				           i.next_due_date AS own_due, e.next_due_date AS machine_due,
				           -- Who the reminder goes to: the primary contact, else the client's registered number / mail.
				           k.name AS contact_name, COALESCE(NULLIF(k.phone, ''), c.phone) AS contact_phone,
				           COALESCE(NULLIF(k.email, ''), c.email) AS contact_email
				    FROM service_request_item i
				    JOIN service_request r ON r.id = i.request_id
				    JOIN client c ON c.id = r.client_id
				    JOIN equipment e ON e.id = i.equipment_id
				    LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
				    WHERE (CAST(:status AS text) IS NULL OR r.status = :status)
				      AND (CAST(:clientId AS bigint) IS NULL OR r.client_id = :clientId)
				      AND (CAST(:fromDate AS date) IS NULL OR r.request_date >= :fromDate)
				      AND (CAST(:toDate AS date) IS NULL OR r.request_date <= :toDate)
				      AND (CAST(:q AS text) IS NULL OR lower(r.request_no) LIKE :q OR c.name_norm LIKE :q
				           OR lower(i.ulr_no) LIKE :q OR lower(e.serial_no) LIKE :q)
				), dated AS (
				    SELECT m.*,
				           CASE WHEN service_type <> 'QA_TEST' OR item_status <> 'REPORT_ISSUED' THEN NULL
				                WHEN retested THEN own_due
				                ELSE machine_due END AS recalibration
				    FROM machine_row m
				)
				SELECT request_id AS "requestId", request_no AS "requestNo", request_date AS "requestDate",
				       request_status AS "requestStatus", client_id AS "clientId", client_name AS "clientName",
				       city AS "clientCity", state AS "clientState", id, service_type AS "serviceType",
				       item_status AS "itemStatus", ulr_no AS "ulrNo", report_date AS "reportDate", test_date AS "testDate",
				       qa_result AS "qaResult", equipment_id AS "equipmentId", modality, make, model, serial_no AS "serialNo",
				       recalibration AS "recalibrationDate", contact_name AS "contactName", contact_phone AS "contactPhone",
				       contact_email AS "contactEmail",
				       CASE WHEN reminder IN ('OVERDUE', 'DUE_SOON', 'VALID') THEN recalibration - CAST(:today AS date) END
				           AS "daysLeft",
				       reminder, count(*) OVER () AS total
				FROM (SELECT dated.*,
				             CASE WHEN item_status = 'NOT_TESTED' THEN 'NOT_TESTED'
				                  WHEN item_status <> 'REPORT_ISSUED' AND request_status = 'CANCELLED' THEN 'CANCELLED'
				                  WHEN item_status <> 'REPORT_ISSUED' THEN 'PENDING'
				                  WHEN service_type <> 'QA_TEST' THEN 'ISSUED'
				                  WHEN retested THEN 'RETESTED'
				                  WHEN equipment_status = 'DECOMMISSIONED' THEN 'DECOMMISSIONED'
				                  WHEN qa_result = 'FAIL' THEN 'FAILED'
				                  WHEN recalibration IS NULL THEN 'NO_DATE'
				                  WHEN recalibration < :today THEN 'OVERDUE'
				                  WHEN recalibration <= :soon THEN 'DUE_SOON'
				                  ELSE 'VALID' END AS reminder
				      FROM dated) x
				ORDER BY (request_status IN ('COMPLETED', 'CANCELLED')), request_date DESC, request_id DESC, id
				LIMIT :limit OFFSET :offset"""))
			.param("status", Checks.blankToNull(status), Types.VARCHAR)
			.param("clientId", clientId, Types.BIGINT)
			.param("fromDate", from, Types.DATE)
			.param("toDate", to, Types.DATE)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("limit", p.limit())
			.param("offset", p.offset())
			.query(JsonRow.MAPPER)
			.list());
	}

	/** Everything the request page and the printed job card need. */
	public Map<String, Object> get(long id) {
		Map<String, Object> request = dates.bind(jdbc.sql("SELECT " + SUMMARY_COLUMNS + """
				       r.notes, r.cancel_reason AS "cancelReason", r.created_at AS "createdAt", u.full_name AS "createdBy",
				       c.name AS "clientName", c.client_code AS "clientCode", c.address, c.city, c.district, c.state, c.pin,
				       c.phone AS "clientPhone", c.elora_institute_id AS "eloraInstituteId",
				       p.name AS "contactName", p.designation AS "contactDesignation", p.phone AS "contactPhone"
				FROM service_request r
				JOIN client c ON c.id = r.client_id
				LEFT JOIN client_contact p ON p.client_id = c.id AND p.is_primary
				LEFT JOIN app_user u ON u.id = r.created_by
				WHERE r.id = :id"""))
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(ServiceRequestService::notFound);
		request.put("items", jdbc.sql("""
				SELECT i.id, i.equipment_id AS "equipmentId", i.service_type AS "serviceType",
				       i.item_status AS "itemStatus", i.not_tested_reason AS "notTestedReason", i.ulr_no AS "ulrNo",
				       i.report_date AS "reportDate", e.modality, e.make, e.model, e.serial_no AS "serialNo",
				       e.aerb_equipment_id AS "aerbEquipmentId", e.licence_reg_no AS "licenceRegNo",
				       e.tube_serial AS "tubeSerial", e.max_kvp AS "maxKvp", e.max_ma AS "maxMa", e.room,
				       e.next_due_date AS "nextDueDate"
				FROM service_request_item i
				JOIN equipment e ON e.id = i.equipment_id
				WHERE i.request_id = :id
				ORDER BY i.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		return request;
	}

	public List<Map<String, Object>> notes(long id) {
		requireExists(id);
		return jdbc.sql("""
				SELECT id, author_name AS "authorName", body, created_at AS "createdAt"
				FROM service_request_note
				WHERE request_id = :id
				ORDER BY id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list();
	}

	public List<Map<String, Object>> activity(long id) {
		requireExists(id);
		return jdbc.sql("""
				SELECT a.id, a.action, u.full_name AS "by", a.created_at AS "at", a.details ->> 'from' AS "from",
				       a.details ->> 'to' AS "to", a.details ->> 'serialNo' AS "serialNo"
				FROM crm_audit a
				LEFT JOIN app_user u ON u.id = a.user_id
				WHERE a.entity = 'SERVICE_REQUEST' AND a.entity_id = :id
				ORDER BY a.created_at DESC, a.id DESC
				LIMIT 200""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list();
	}

	/* ---------- Writing ---------- */

	/** Not reachable from the API: there pending work comes only from an approved SRF ({@link #createForApprovedSrf}). */
	@Transactional
	public Map<String, Object> create(ServiceRequestForm form, SessionUser user) {
		Access.require(user, Access.REQUEST_EDIT);
		if (form.clientId() == null) {
			throw ApiException.invalid("clientId", "Choose a client");
		}
		if (form.items() == null || form.items().isEmpty()) {
			throw ApiException.invalid("items", "Choose at least one machine");
		}
		if (form.items().size() > MAX_MACHINES) {
			throw ApiException.invalid("items", "A request can have at most " + MAX_MACHINES + " machines");
		}
		LocalDate date = form.requestDate() == null ? dates.today()
				: Checks.date(form.requestDate(), "requestDate", "Request date");
		if (date.isAfter(dates.today())) {
			throw ApiException.invalid("requestDate", "Request date can't be in the future");
		}
		String priority = form.priority() == null ? "NORMAL"
				: Checks.oneOf(PRIORITIES, form.priority(), "priority", "Priority");
		String notes = Checks.text(form.notes(), 2000, "notes", "Notes");
		Set<ServiceRequestForm.Item> unique = new HashSet<>();
		for (ServiceRequestForm.Item item : form.items()) {
			if (item == null || item.equipmentId() == null) {
				throw ApiException.invalid("items", "Choose at least one machine");
			}
			Checks.oneOf(TYPES, item.serviceType(), "items", "Service type");
			if (!unique.add(item)) {
				throw ApiException.invalid("items", "The same machine and service is listed twice");
			}
		}
		Map<Long, Machine> machines = lockMachines(
				form.items().stream().map(ServiceRequestForm.Item::equipmentId).toList());
		if (machines.values().stream().anyMatch(machine -> machine.clientId() != form.clientId())) {
			throw ApiException.invalid("items", "All machines must belong to the chosen client");
		}
		return insert(form.clientId(), date, priority, notes, form.items(), machines, user);
	}

	/**
	 * For the SRF module, when a signed SRF is approved: the pending work, one QA test line per machine. The caller
	 * checks who may approve and runs this in its own transaction.
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public Map<String, Object> createForApprovedSrf(long clientId, LocalDate requestDate, List<Long> equipmentIds,
			String notes, SessionUser user) {
		if (equipmentIds.isEmpty() || equipmentIds.size() > MAX_MACHINES) {
			throw ApiException.invalid("items", "A request can have between 1 and " + MAX_MACHINES + " machines");
		}
		Map<Long, Machine> machines = lockMachines(equipmentIds);
		if (machines.values().stream().anyMatch(machine -> machine.clientId() != clientId)) {
			throw ApiException.invalid("items", "All machines must belong to the SRF's hospital");
		}
		LocalDate date = requestDate.isAfter(dates.today()) ? dates.today() : requestDate;
		List<ServiceRequestForm.Item> items = equipmentIds.stream()
			.distinct()
			.map(id -> new ServiceRequestForm.Item(id, QA_TEST))
			.toList();
		return insert(clientId, date, "NORMAL", Checks.text(notes, 2000, "notes", "Notes"), items, machines, user);
	}

	/**
	 * For QaReportHook: a request for one machine's QA test, made when its report is issued and no open request has
	 * it. Like the hooks it does not check roles.
	 */
	long createForQaReport(long equipmentId, LocalDate requestDate, SessionUser user) {
		Map<Long, Machine> machines = lockMachines(List.of(equipmentId));
		Map<String, Object> created = insert(machines.get(equipmentId).clientId(), requestDate, "NORMAL",
				"Made when the QA report was issued", List.of(new ServiceRequestForm.Item(equipmentId, QA_TEST)), machines,
				user);
		return (long) created.get("id");
	}

	/**
	 * One NEW request per client for the chosen machines. If one machine is refused, nothing is saved. Not reachable
	 * from the API: there pending work comes only from an approved SRF.
	 */
	@Transactional
	public List<Map<String, Object>> createBulk(List<Long> equipmentIds, String rawNotes, SessionUser user) {
		Access.require(user, Access.REQUEST_EDIT);
		if (equipmentIds == null || equipmentIds.isEmpty() || equipmentIds.stream().anyMatch(Objects::isNull)) {
			throw ApiException.invalid("equipmentIds", "Choose at least one machine");
		}
		if (equipmentIds.size() > MAX_MACHINES) {
			throw ApiException.invalid("equipmentIds", "Choose at most " + MAX_MACHINES + " machines");
		}
		String notes = Checks.text(rawNotes, 2000, "notes", "Notes");
		Map<Long, Machine> machines = lockMachines(equipmentIds);
		Map<Long, List<ServiceRequestForm.Item>> byClient = new TreeMap<>();
		machines.forEach((id, machine) -> byClient.computeIfAbsent(machine.clientId(), key -> new ArrayList<>())
			.add(new ServiceRequestForm.Item(id, QA_TEST)));
		List<Map<String, Object>> created = new ArrayList<>();
		byClient.forEach((clientId, items) -> created
			.add(insert(clientId, dates.today(), "NORMAL", notes, items, machines, user)));
		return created;
	}

	@Transactional
	public void cancel(long id, String rawReason, SessionUser user) {
		Access.require(user, Access.REQUEST_EDIT);
		String reason = Checks.reason(rawReason, 10, 500);
		Current current = lock(id);
		// BECQ to confirm (D3): issued reports stay valid, so such a request is finished, not cancelled.
		if (items(id).stream().anyMatch(item -> item.status().equals("REPORT_ISSUED"))) {
			throw ApiException.conflict(null,
					"Reports were already issued for this request; mark the other machines Not tested instead");
		}
		closeAsCancelled(current, reason, user);
	}

	@Transactional
	public void markNotTested(long id, long itemId, String rawReason, SessionUser user) {
		Access.require(user, Access.REQUEST_WORK);
		String reason = Checks.required(rawReason, 500, "reason", "Reason");
		Current current = lock(id);
		requireOpen(current);
		Item item = items(id).stream()
			.filter(candidate -> candidate.id() == itemId)
			.findFirst()
			.orElseThrow(() -> ApiException.notFound("This machine is not in the request"));
		requireNotDone(item);
		notTested(id, item, reason, user);
		completeIfDone(current, user);
	}

	private void notTested(long requestId, Item item, String reason, SessionUser user) {
		jdbc.sql("UPDATE service_request_item SET item_status = 'NOT_TESTED', not_tested_reason = :reason WHERE id = :id")
			.param("reason", reason)
			.param("id", item.id())
			.update();
		auditItem(requestId, item, "NOT_TESTED", user);
	}

	@Transactional
	public long addNote(long id, String rawBody, SessionUser user) {
		Access.require(user, Access.REQUEST_WORK);
		String body = Checks.required(rawBody, 2000, "body", "Note");
		requireExists(id);
		long noteId = jdbc.sql("""
				INSERT INTO service_request_note (request_id, user_id, author_name, body)
				VALUES (:id, :userId, :author, :body)
				RETURNING id""")
			.param("id", id)
			.param("userId", user.id())
			.param("author", user.name())
			.param("body", body)
			.query(Long.class)
			.single();
		audit.record(user, "NOTE", CrmAudit.REQUEST, id, Map.of("noteId", noteId));
		return noteId;
	}

	/**
	 * Called by EquipmentService when a machine is decommissioned, in the same transaction and after it locked the
	 * machine. Its unfinished items can't be tested any more. Not role-checked: whoever may decommission may do this.
	 */
	// BECQ to confirm (D2): decommissioning marks the machine's open items "Not tested".
	@Transactional(propagation = Propagation.MANDATORY)
	public void closeItemsOfDecommissionedMachine(long equipmentId, String reason, SessionUser user) {
		List<Long> requestIds = jdbc.sql("""
				SELECT DISTINCT i.request_id
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id = :id AND r.status IN
				""" + SharedSql.OPEN_STATUSES + " AND " + SharedSql.UNFINISHED_ITEM + """
				ORDER BY i.request_id""")
			.param("id", equipmentId)
			.query(Long.class)
			.list();
		for (long requestId : requestIds) {
			Current current = lock(requestId);
			for (Item item : items(requestId)) {
				if (item.equipmentId() == equipmentId && !item.done()) {
					notTested(requestId, item, "Machine decommissioned: " + reason, user);
				}
			}
			completeIfDone(current, user);
		}
	}

	/* ---------- Hooks for the Scheduler ---------- */

	@Transactional
	public void markScheduled(long requestId, LocalDate visitDate, String engineerName, SessionUser user) {
		if (Checks.date(visitDate, "visitDate", "Visit date") == null) {
			throw ApiException.invalid("visitDate", "Visit date is required");
		}
		String engineer = Checks.required(engineerName, 120, "engineer", "Engineer");
		Current current = lock(requestId);
		requireAllowed(current, RequestStatus.SCHEDULED);
		jdbc.sql("""
				UPDATE service_request SET status = 'SCHEDULED', visit_date = :visitDate, visit_engineer = :engineer,
				    updated_at = now()
				WHERE id = :id""")
			.param("visitDate", visitDate)
			.param("engineer", engineer)
			.param("id", requestId)
			.update();
		auditStatus(current, RequestStatus.SCHEDULED, user);
	}

	/** Moves a booked visit to another day or engineer; the request stays SCHEDULED. */
	@Transactional
	public void markRescheduled(long requestId, LocalDate visitDate, String engineerName, SessionUser user) {
		if (Checks.date(visitDate, "visitDate", "Visit date") == null) {
			throw ApiException.invalid("visitDate", "Visit date is required");
		}
		String engineer = Checks.required(engineerName, 120, "engineer", "Engineer");
		Current current = lock(requestId);
		if (current.status() != RequestStatus.SCHEDULED) {
			throw ApiException.conflict(null, "Only a scheduled visit can be moved; this request is " + current.status().label());
		}
		LocalDate before = jdbc.sql("SELECT visit_date FROM service_request WHERE id = :id")
			.param("id", requestId)
			.query(LocalDate.class)
			.single();
		jdbc.sql("UPDATE service_request SET visit_date = :visitDate, visit_engineer = :engineer, updated_at = now() WHERE id = :id")
			.param("visitDate", visitDate)
			.param("engineer", engineer)
			.param("id", requestId)
			.update();
		audit.record(user, "RESCHEDULE", CrmAudit.REQUEST, requestId,
				Map.of("from", before.toString(), "to", visitDate.toString(), "engineer", engineer));
	}

	@Transactional
	public void markUnscheduled(long requestId, SessionUser user) {
		Current current = lock(requestId);
		requireAllowed(current, RequestStatus.NEW);
		jdbc.sql("""
				UPDATE service_request SET status = 'NEW', visit_date = NULL, visit_engineer = NULL, updated_at = now()
				WHERE id = :id""")
			.param("id", requestId)
			.update();
		auditStatus(current, RequestStatus.NEW, user);
	}

	/* ---------- Hooks for QA & Reports ---------- */

	/** For the machine's QA test, or its only other service when the request has no QA test for it. */
	@Transactional
	public void markItemInProgress(long requestId, long equipmentId, SessionUser user) {
		markItemInProgress(requestId, equipmentId, null, user);
	}

	@Transactional
	public void markItemInProgress(long requestId, long equipmentId, String serviceType, SessionUser user) {
		Current current = lock(requestId);
		requireOpen(current);
		Item item = find(requestId, equipmentId, serviceType);
		requireNotDone(item);
		if (item.status().equals("PENDING")) {
			jdbc.sql("UPDATE service_request_item SET item_status = 'IN_PROGRESS' WHERE id = :id")
				.param("id", item.id())
				.update();
			auditItem(requestId, item, "IN_PROGRESS", user);
		}
		start(current, user);
	}

	/** For the machine's QA test, or its only other service when the request has no QA test for it. */
	@Transactional
	public void markItemReportIssued(long requestId, long equipmentId, String ulrNo, LocalDate reportDate,
			SessionUser user) {
		markItemReportIssued(requestId, equipmentId, null, ulrNo, reportDate, user);
	}

	@Transactional
	public void markItemReportIssued(long requestId, long equipmentId, String serviceType, String ulrNo,
			LocalDate reportDate, SessionUser user) {
		String ulr = Checks.required(ulrNo, 60, "ulrNo", "ULR number");
		if (Checks.date(reportDate, "reportDate", "Report date") == null) {
			throw ApiException.invalid("reportDate", "Report date is required");
		}
		Current current = lock(requestId);
		requireOpen(current);
		Item item = find(requestId, equipmentId, serviceType);
		requireNotDone(item);
		jdbc.sql("""
				SELECT r.request_no
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				WHERE i.ulr_no = :ulr AND i.id <> :id
				LIMIT 1""")
			.param("ulr", ulr)
			.param("id", item.id())
			.query(String.class)
			.optional()
			.ifPresent(used -> {
				throw ApiException.conflict("ulrNo", "This ULR number is already used on " + used);
			});
		jdbc.sql("""
				UPDATE service_request_item SET item_status = 'REPORT_ISSUED', ulr_no = :ulr, report_date = :reportDate
				WHERE id = :id""")
			.param("ulr", ulr)
			.param("reportDate", reportDate)
			.param("id", item.id())
			.update();
		auditItem(requestId, item, "REPORT_ISSUED", user);
		completeIfDone(start(current, user), user);
	}

	/**
	 * After markItemReportIssued and the machine's QA result: keeps on the item its test date, result and the
	 * recalibration date this test set (the machine's due date rule; none when it failed). For QaReportHook.
	 */
	void recordItemQaResult(long requestId, long equipmentId, String ulrNo, LocalDate testDate, String result) {
		jdbc.sql("""
				UPDATE service_request_item i
				SET test_date = :testDate, qa_result = :result,
				    next_due_date = CASE WHEN :result = 'PASS'
				        THEN (CAST(:testDate AS date) + make_interval(months => :months) - INTERVAL '1 day')::date END
				FROM equipment e
				WHERE e.id = i.equipment_id AND i.request_id = :requestId AND i.equipment_id = :equipmentId
				  AND i.ulr_no = :ulr""")
			.param("testDate", testDate)
			.param("result", result)
			.param("months", settings.qaFrequencyMonths())
			.param("requestId", requestId)
			.param("equipmentId", equipmentId)
			.param("ulr", Checks.required(ulrNo, 60, "ulrNo", "ULR number"))
			.update();
	}

	/* ---------- Rules ---------- */

	private record Machine(long clientId, String serialNo, boolean decommissioned) {
	}

	private record Current(long id, RequestStatus status) {
	}

	private record Item(long id, long equipmentId, String serviceType, String status, String serialNo) {

		boolean done() {
			return status.equals("REPORT_ISSUED") || status.equals("NOT_TESTED");
		}
	}

	/** Locks the machines in id order, so two users choosing the same machines can neither race nor deadlock. */
	private Map<Long, Machine> lockMachines(Collection<Long> ids) {
		Set<Long> wanted = new HashSet<>(ids);
		Map<Long, Machine> machines = new TreeMap<>();
		jdbc.sql("""
				SELECT id, client_id, serial_no, status
				FROM equipment
				WHERE id IN (:ids)
				ORDER BY id
				FOR UPDATE""")
			.param("ids", wanted)
			.query(rs -> {
				machines.put(rs.getLong("id"), new Machine(rs.getLong("client_id"), rs.getString("serial_no"),
						"DECOMMISSIONED".equals(rs.getString("status"))));
			});
		if (machines.size() != wanted.size()) {
			throw ApiException.invalid("items", "One of the machines no longer exists");
		}
		machines.values().stream().filter(Machine::decommissioned).findFirst().ifPresent(machine -> {
			throw ApiException.invalid("items", "Machine " + machine.serialNo() + " is decommissioned");
		});
		return machines;
	}

	/** The machines must already be locked. */
	private Map<String, Object> insert(long clientId, LocalDate date, String priority, String notes,
			List<ServiceRequestForm.Item> items, Map<Long, Machine> machines, SessionUser user) {
		// The hospital's one SRF number: every request of the same hospital carries it. Taken before the client's
		// share lock below, as giving a first SRF locks the client row for update.
		String number = srf.forClient(clientId, date);
		clients.requireActive(clientId);
		refuseOpenElsewhere(items, machines);
		long id = jdbc.sql("""
				INSERT INTO service_request (request_no, request_date, client_id, priority, notes, created_by)
				VALUES (:number, :date, :clientId, :priority, :notes, :userId)
				RETURNING id""")
			.param("number", number)
			.param("date", date)
			.param("clientId", clientId)
			.param("priority", priority)
			.param("notes", notes, Types.VARCHAR)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		for (ServiceRequestForm.Item item : items) {
			jdbc.sql("""
					INSERT INTO service_request_item (request_id, equipment_id, service_type)
					VALUES (:id, :equipmentId, :type)""")
				.param("id", id)
				.param("equipmentId", item.equipmentId())
				.param("type", item.serviceType())
				.update();
		}
		audit.record(user, "CREATE", CrmAudit.REQUEST, id, Map.of("requestNo", number, "machines", items.size()));
		return Map.of("id", id, "requestNo", number);
	}

	private void refuseOpenElsewhere(List<ServiceRequestForm.Item> items, Map<Long, Machine> machines) {
		Map<ServiceRequestForm.Item, String> open = new HashMap<>();
		jdbc.sql("""
				SELECT i.equipment_id, i.service_type, r.request_no
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id IN (:ids) AND r.status IN
				""" + SharedSql.OPEN_STATUSES + " AND " + SharedSql.UNFINISHED_ITEM)
			.param("ids", items.stream().map(ServiceRequestForm.Item::equipmentId).collect(Collectors.toSet()))
			.query(rs -> {
				open.put(new ServiceRequestForm.Item(rs.getLong("equipment_id"), rs.getString("service_type")),
						rs.getString("request_no"));
			});
		for (ServiceRequestForm.Item item : items) {
			if (open.containsKey(item)) {
				throw ApiException.conflict("items", "Machine " + machines.get(item.equipmentId()).serialNo()
						+ " is already in " + open.get(item));
			}
		}
	}

	private Item find(long requestId, long equipmentId, String serviceType) {
		List<Item> candidates = items(requestId).stream().filter(item -> item.equipmentId() == equipmentId).toList();
		if (candidates.isEmpty()) {
			throw ApiException.notFound("This machine is not in the request");
		}
		if (serviceType == null && candidates.size() == 1) {
			return candidates.getFirst();
		}
		String wanted = serviceType == null ? QA_TEST : serviceType;
		return candidates.stream()
			.filter(item -> item.serviceType().equals(wanted))
			.findFirst()
			.orElseThrow(() -> ApiException.invalid("serviceType", "Say which service of this machine is meant"));
	}

	private List<Item> items(long requestId) {
		return jdbc.sql("""
				SELECT i.id, i.equipment_id, i.service_type, i.item_status, e.serial_no
				FROM service_request_item i
				JOIN equipment e ON e.id = i.equipment_id
				WHERE i.request_id = :id
				ORDER BY i.id""")
			.param("id", requestId)
			.query((rs, n) -> new Item(rs.getLong("id"), rs.getLong("equipment_id"), rs.getString("service_type"),
					rs.getString("item_status"), rs.getString("serial_no")))
			.list();
	}

	private Current start(Current current, SessionUser user) {
		if (current.status() != RequestStatus.IN_PROGRESS) {
			return change(current, RequestStatus.IN_PROGRESS, user);
		}
		// Work on any machine counts as activity, so a request being worked on is not stuck.
		jdbc.sql("UPDATE service_request SET updated_at = now() WHERE id = :id").param("id", current.id()).update();
		return current;
	}

	/** Once every machine is done: completed when a report was issued, otherwise cancelled with the reasons. */
	private void completeIfDone(Current current, SessionUser user) {
		List<Item> items = items(current.id());
		if (!items.stream().allMatch(Item::done)) {
			return;
		}
		if (items.stream().anyMatch(item -> item.status().equals("REPORT_ISSUED"))) {
			change(current, RequestStatus.COMPLETED, user);
			return;
		}
		// BECQ to confirm (D1): a request where no machine could be tested closes as cancelled.
		String reasons = String.join("; ", jdbc.sql("""
				SELECT not_tested_reason FROM service_request_item WHERE request_id = :id ORDER BY id""")
			.param("id", current.id())
			.query(String.class)
			.list());
		String reason = "All machines not tested: " + reasons;
		closeAsCancelled(current, reason.length() > 500 ? reason.substring(0, 500) : reason, user);
	}

	private void closeAsCancelled(Current current, String reason, SessionUser user) {
		requireAllowed(current, RequestStatus.CANCELLED);
		jdbc.sql("""
				UPDATE service_request SET status = 'CANCELLED', cancel_reason = :reason, updated_at = now()
				WHERE id = :id""")
			.param("reason", reason)
			.param("id", current.id())
			.update();
		auditStatus(current, RequestStatus.CANCELLED, user);
	}

	private Current change(Current current, RequestStatus next, SessionUser user) {
		requireAllowed(current, next);
		jdbc.sql("""
				UPDATE service_request SET status = :status,
				    completed_at = CASE WHEN CAST(:status AS text) = 'COMPLETED' THEN now() END, updated_at = now()
				WHERE id = :id""")
			.param("status", next.name())
			.param("id", current.id())
			.update();
		auditStatus(current, next, user);
		return new Current(current.id(), next);
	}

	private static void requireAllowed(Current current, RequestStatus next) {
		if (!current.status().canBecome(next)) {
			throw ApiException.conflict(null,
					"A request that is " + current.status().label() + " can't become " + next.label());
		}
	}

	private static void requireOpen(Current current) {
		if (!current.status().open()) {
			throw ApiException.conflict(null, "This request is already " + current.status().label());
		}
	}

	private static void requireNotDone(Item item) {
		if (item.done()) {
			throw ApiException.conflict(null, "Machine " + item.serialNo() + " is already finished in this request");
		}
	}

	private void auditStatus(Current from, RequestStatus to, SessionUser user) {
		audit.record(user, "STATUS", CrmAudit.REQUEST, from.id(), Map.of("from", from.status().name(), "to", to.name()));
	}

	private void auditItem(long requestId, Item item, String to, SessionUser user) {
		audit.record(user, "ITEM", CrmAudit.REQUEST, requestId, Map.of("equipmentId", item.equipmentId(),
				"serialNo", item.serialNo(), "serviceType", item.serviceType(), "from", item.status(), "to", to));
	}

	/** Locks the request until the transaction ends, so two modules can't change it at the same moment. */
	private Current lock(long id) {
		return jdbc.sql("SELECT status FROM service_request WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query((rs, n) -> new Current(id, RequestStatus.valueOf(rs.getString("status"))))
			.optional()
			.orElseThrow(ServiceRequestService::notFound);
	}

	private void requireExists(long id) {
		jdbc.sql("SELECT id FROM service_request WHERE id = :id")
			.param("id", id)
			.query(Long.class)
			.optional()
			.orElseThrow(ServiceRequestService::notFound);
	}

	/** The answer to raising a request any other way than by approving its signed SRF. */
	public static ApiException onlyFromApprovedSrf() {
		return ApiException.conflict("srf", "A request is made when its signed SRF is approved. Raise an SRF for the hospital");
	}

	private static ApiException notFound() {
		return ApiException.notFound("Request not found");
	}
}
