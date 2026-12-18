package com.becq.qamanager.dashboard;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.aerb.AuthorisationService;
import com.becq.qamanager.compliance.common.ComplianceAccess;
import com.becq.qamanager.compliance.instruments.Calibrations;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.CrmLookupService;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.SharedSql;
import com.becq.qamanager.crm.equipment.DueCalculator;
import com.becq.qamanager.crm.service.RequestStatus;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Read models for the dashboard. Existing module services remain the owners of writes and business rules. */
@Service
public class DashboardService {

	private static final Set<String> OPERATIONS = Set.of("ADMIN", "TECHNICAL_MANAGER", "VIEWER");
	private static final Set<String> TEAM = Set.of("ADMIN", "TECHNICAL_MANAGER");
	private static final Set<String> COMPLIANCE = Set.of("ADMIN", "QUALITY_MANAGER");
	/** FR-DB-01's default window, for staff certificates; instruments and licences keep their module's own. */
	private static final int STAFF_ALERT_DAYS = 30;
	private static final Set<String> QA_BUCKETS = Set.of("VALID", "DUE_SOON", "OVERDUE", "NO_QA", "FAILED");
	private static final int DETAIL_SIZE = 12;
	private static final String EQUIPMENT = """
			WITH machines AS (
			    SELECT e.id, e.modality, e.status, e.serial_no AS "serialNo", e.next_due_date AS "nextDueDate",
			""" + DueCalculator.COLUMNS_SQL + """
			           e.aerb_status AS "aerbStatus", c.name AS "clientName"
			    FROM equipment e JOIN client c ON c.id = e.client_id
			    WHERE
			""" + SharedSql.VISITED + ") ";
	private static final String REQUEST_FILTER = """
			AND (:clientId = 0 OR r.client_id = :clientId)
			AND (:modality = '' OR EXISTS (
			    SELECT 1 FROM service_request_item i JOIN equipment e ON e.id = i.equipment_id
			    WHERE i.request_id = r.id AND e.modality = :modality))
			""";
	private static final String VISITS = """
			FROM visit v JOIN service_request r ON r.id = v.request_id
			JOIN client c ON c.id = r.client_id
			LEFT JOIN app_user u ON u.id = v.engineer_id
			WHERE v.cancelled_at IS NULL AND r.status <> 'CANCELLED'
			  AND (:own = 0 OR v.engineer_id = :own)
			""";
	private static final String QA_OUTCOME = """
			a.entity = 'EQUIPMENT' AND a.action = 'QA_RESULT'
			AND a.details ->> 'result' IN ('PASS', 'FAIL')
			AND a.details ->> 'testDate' IS NOT NULL
			""";

	private final JdbcClient jdbc;
	private final QaDates dates;
	private final CrmLookupService crm;
	private final DashboardFinance finance;

	public DashboardService(JdbcClient jdbc, QaDates dates, CrmLookupService crm, DashboardFinance finance) {
		this.jdbc = jdbc;
		this.dates = dates;
		this.crm = crm;
		this.finance = finance;
	}

	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public Map<String, Object> current(SessionUser user) {
		LocalDate today = dates.today();
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("today", today.toString());
		if (Access.has(user, OPERATIONS) || Access.has(user, Set.of("ACCOUNTS"))) {
			result.put("clients", count("SELECT count(*) FROM client"));
		}
		if (Access.has(user, OPERATIONS)) {
			result.put("summary", crm.summary());
			result.put("equipment", due(EQUIPMENT + """
					SELECT modality, "dueStatus", count(*) FROM machines GROUP BY modality, "dueStatus"
					""").query(JsonRow.MAPPER).list());
			result.put("equipmentAlerts", due(EQUIPMENT + """
					SELECT * FROM machines WHERE "dueStatus" IN ('OVERDUE', 'DUE_SOON')
					ORDER BY "nextDueDate", id LIMIT 12
					""").query(JsonRow.MAPPER).list());
			result.put("renewals", due(EQUIPMENT + """
					SELECT * FROM machines WHERE "nextDueDate" BETWEEN :today AND :today + 30
					ORDER BY "nextDueDate", id LIMIT 8
					""").query(JsonRow.MAPPER).list());
		}
		boolean own = Access.has(user, Set.of("ENGINEER"));
		if (own || Access.has(user, TEAM)) {
			long engineerId = own ? user.id() : 0L;
			result.put("visits", visits(engineerId, today));
			result.put("workQueue", workQueue(engineerId));
			result.put("visitCounts", visitCounts(engineerId, today));
			if (own) {
				result.put("assignedQa", assignedQa(engineerId));
				result.put("returnedReports", returnedReports(engineerId));
			}
			else {
				result.put("reviews", reviews());
				result.put("failedQa", failedQa());
				result.put("activeQa", count("""
						SELECT count(*) FROM service_request_item i JOIN service_request r ON r.id = i.request_id
						WHERE i.service_type = 'QA_TEST' AND i.item_status = 'IN_PROGRESS' AND r.status IN
						""" + SharedSql.OPEN_STATUSES));
			}
		}
		if (Access.has(user, COMPLIANCE)) {
			result.put("compliance", compliance());
		}
		// Each kind goes to those who may open its page: instruments and licences follow Compliance, staff
		// certificates follow Staff Management (managers).
		boolean compliancePages = Access.has(user, ComplianceAccess.READ);
		boolean staffPages = Access.has(user, TEAM);
		if (compliancePages || staffPages) {
			result.put("expiries", expiries(today, compliancePages, staffPages));
		}
		if (Access.has(user, Access.MONEY_READ)) {
			result.put("finance", finance.current(user));
		}
		result.put("activity", activity(user));
		return result;
	}

	@Transactional(readOnly = true)
	public Map<String, Object> period(LocalDate from, LocalDate to, Long clientId, String modality, SessionUser user) {
		Map<String, Object> result = new LinkedHashMap<>();
		if (Access.has(user, OPERATIONS)) {
			result.put("requests", scoped("""
					SELECT r.status, count(*) FROM service_request r WHERE r.request_date BETWEEN :from AND :to
					""" + REQUEST_FILTER + " GROUP BY r.status", from, to, clientId, modality).query(JsonRow.MAPPER).list());
		}
		if (Access.has(user, TEAM)) {
			result.put("qa", scoped("""
					SELECT a.details ->> 'testDate' AS day, a.details ->> 'result' AS result, count(*)
					FROM crm_audit a JOIN equipment e ON e.id = a.entity_id WHERE
					""" + QA_OUTCOME + """
					AND a.details ->> 'testDate' BETWEEN CAST(:from AS text) AND CAST(:to AS text)
					AND (:clientId = 0 OR e.client_id = :clientId) AND (:modality = '' OR e.modality = :modality)
					GROUP BY day, result
					""", from, to, clientId, modality).query(JsonRow.MAPPER).list());
		}
		boolean own = Access.has(user, Set.of("ENGINEER"));
		if (own || Access.has(user, TEAM)) {
			LocalDate today = dates.today();
			result.put("workload", jdbc.sql("""
					SELECT v.engineer_id AS "engineerId", u.full_name AS engineer, count(*) AS assigned,
					       count(*) FILTER (WHERE r.status = 'COMPLETED') AS completed,
					       count(*) FILTER (WHERE r.status = 'IN_PROGRESS') AS "inProgress",
					       count(*) FILTER (WHERE r.status IN ('NEW', 'SCHEDULED')) AS pending,
					       count(*) FILTER (WHERE v.visit_date < :today AND r.status IN ('NEW', 'SCHEDULED')) AS overdue
					""" + VISITS + """
					AND v.visit_date BETWEEN :from AND :to AND v.engineer_id IS NOT NULL
					GROUP BY v.engineer_id, u.full_name ORDER BY assigned DESC, engineer
					""").param("today", today).param("from", from).param("to", to).param("own", own ? user.id() : 0L)
				.query(JsonRow.MAPPER).list());
			if (own) {
				result.put("completedQa", jdbc.sql("""
						SELECT count(*) FROM service_request_item i
						JOIN visit_machine vm ON vm.request_item_id = i.id AND vm.open JOIN visit v ON v.id = vm.visit_id
						WHERE v.engineer_id = :own AND i.service_type = 'QA_TEST'
						  AND i.item_status = 'REPORT_ISSUED' AND i.report_date BETWEEN :from AND :to
						""").param("own", user.id()).param("from", from).param("to", to).query(Long.class).single());
			}
		}
		if (Access.has(user, Access.MONEY_READ)) {
			result.put("finance", finance.period(from, to));
		}
		return result;
	}

	public Map<String, Object> equipmentDetails(String status, int page, SessionUser user) {
		if (!Access.has(user, OPERATIONS)) {
			throw new ResponseStatusException(HttpStatus.FORBIDDEN);
		}
		if (!QA_BUCKETS.contains(status) || page < 1) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
		}
		List<Map<String, Object>> items = due(EQUIPMENT + """
				SELECT id, modality, "serialNo", "clientName", "nextDueDate"
				FROM machines WHERE "dueStatus" = :status
				ORDER BY "nextDueDate", id LIMIT :limit OFFSET :offset
				""").param("status", status).param("limit", DETAIL_SIZE + 1).param("offset", (page - 1L) * DETAIL_SIZE)
			.query(JsonRow.MAPPER).list();
		return details(items);
	}

	public Map<String, Object> requestDetails(LocalDate from, LocalDate to, String status, Long clientId, String modality,
			int page, SessionUser user) {
		if (!Access.has(user, OPERATIONS)) {
			throw new ResponseStatusException(HttpStatus.FORBIDDEN);
		}
		if (page < 1 || Arrays.stream(RequestStatus.values()).noneMatch(value -> value.name().equals(status))) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
		}
		return details(scoped("""
				SELECT r.id, r.request_no AS "requestNo", r.request_date AS day, c.name AS "clientName"
				FROM service_request r JOIN client c ON c.id = r.client_id
				WHERE r.status = :status AND r.request_date BETWEEN :from AND :to
				""" + REQUEST_FILTER + """
				ORDER BY r.request_date DESC, r.id DESC LIMIT :limit OFFSET :offset
				""", from, to, clientId, modality).param("status", status)
			.param("limit", DETAIL_SIZE + 1).param("offset", (page - 1L) * DETAIL_SIZE).query(JsonRow.MAPPER).list());
	}

	private Map<String, Object> details(List<Map<String, Object>> items) {
		return Map.of("items", items.stream().limit(DETAIL_SIZE).toList(), "more", items.size() > DETAIL_SIZE);
	}

	private Map<String, Object> visits(long own, LocalDate today) {
		return Map.of("today", visitRows(own, today, today), "upcoming", visitRows(own, today.plusDays(1), today.plusDays(30)));
	}

	private List<Map<String, Object>> visitRows(long own, LocalDate from, LocalDate to) {
		return jdbc.sql("""
				SELECT v.id, v.visit_date AS date, r.status, r.request_no AS "requestNo",
				       c.name AS "clientName", c.city, u.full_name AS engineer,
				       (SELECT string_agg(DISTINCT e.modality, ',' ORDER BY e.modality)
				        FROM service_request_item i JOIN equipment e ON e.id = i.equipment_id
				        WHERE i.request_id = r.id) AS modalities
				""" + VISITS + """
				AND v.visit_date BETWEEN :from AND :to
				AND (:from = :to OR r.status IN
				""" + SharedSql.OPEN_STATUSES + """
				)
				ORDER BY v.visit_date, c.name_norm, v.id LIMIT 12
				""").param("own", own).param("from", from).param("to", to).query(JsonRow.MAPPER).list();
	}

	private Map<String, Object> visitCounts(long own, LocalDate today) {
		return jdbc.sql("""
				SELECT count(*) FILTER (WHERE v.visit_date = :today) AS today,
				       count(*) FILTER (WHERE v.visit_date = :today AND r.status = 'COMPLETED') AS completed,
				       count(*) FILTER (WHERE v.visit_date > :today AND r.status IN
				""" + SharedSql.OPEN_STATUSES + """
				) AS upcoming,
				       count(*) FILTER (WHERE v.visit_date < :today AND r.status IN ('NEW', 'SCHEDULED')) AS overdue
				""" + VISITS).param("own", own).param("today", today).query(JsonRow.MAPPER).single();
	}

	private List<Map<String, Object>> workQueue(long own) {
		return due("""
				SELECT r.id, r.request_no AS "requestNo", r.request_date AS "requestDate",
				       coalesce(v.visit_date, r.visit_date) AS "visitDate", r.status, r.priority, c.name AS "clientName",
				""" + SharedSql.STUCK + """
				       AS stuck
				FROM service_request r JOIN client c ON c.id = r.client_id
				-- The request's first open visit (the engineer's own first, for an engineer).
				LEFT JOIN LATERAL (
				    SELECT ov.visit_date, ov.engineer_id FROM visit ov
				    WHERE ov.request_id = r.id AND ov.cancelled_at IS NULL AND (:own = 0 OR ov.engineer_id = :own)
				    ORDER BY ov.visit_date, ov.id LIMIT 1) v ON TRUE
				WHERE (:own = 0 OR v.engineer_id = :own) AND r.status IN
				""" + SharedSql.OPEN_STATUSES + """
				ORDER BY stuck DESC, (r.priority = 'URGENT') DESC, r.request_date, r.id LIMIT 10
				""").param("own", own).query(JsonRow.MAPPER).list();
	}

	private Map<String, Object> assignedQa(long own) {
		return Map.of(
			"count", jdbc.sql("""
					SELECT count(*) FROM service_request_item i
					JOIN visit_machine vm ON vm.request_item_id = i.id AND vm.open JOIN visit v ON v.id = vm.visit_id
					WHERE v.engineer_id = :own AND i.service_type = 'QA_TEST'
					  AND i.item_status IN ('PENDING', 'IN_PROGRESS')
					""").param("own", own).query(Long.class).single(),
			"items", jdbc.sql("""
					SELECT r.id, r.request_no AS "requestNo", c.name AS "clientName", e.serial_no AS "serialNo",
					       e.modality, i.item_status AS status, v.visit_date AS date
					FROM visit v JOIN service_request r ON r.id = v.request_id JOIN client c ON c.id = r.client_id
					JOIN visit_machine vm ON vm.visit_id = v.id AND vm.open
					JOIN service_request_item i ON i.id = vm.request_item_id JOIN equipment e ON e.id = i.equipment_id
					WHERE v.engineer_id = :own AND i.service_type = 'QA_TEST'
					  AND i.item_status IN ('PENDING', 'IN_PROGRESS')
					ORDER BY v.visit_date, r.id, i.id LIMIT 8
					""").param("own", own).query(JsonRow.MAPPER).list());
	}

	/** The engineer's own QA reports sent back by the reviewer, newest first, with the reviewer's note. */
	private Map<String, Object> returnedReports(long own) {
		String mine = """
				FROM qa_report q LEFT JOIN visit v ON v.id = q.visit_id
				WHERE q.status = 'RETURNED' AND (q.submitted_by = :own OR v.engineer_id = :own)
				""";
		return Map.of(
			"count", jdbc.sql("SELECT count(*) " + mine).param("own", own).query(Long.class).single(),
			"items", jdbc.sql("""
					SELECT q.id, q.qa_no AS "qaNo", q.customer_name AS "clientName", q.serial_no AS "serialNo",
					       q.review_note AS note, CAST(timezone('Asia/Kolkata', q.updated_at) AS date) AS day
					""" + mine + " ORDER BY q.updated_at DESC, q.id DESC LIMIT 8").param("own", own)
				.query(JsonRow.MAPPER).list());
	}

	/** QA reports submitted and waiting for a reviewer, oldest first, and those returned to their tester. */
	private Map<String, Object> reviews() {
		return Map.of(
			"pending", count("SELECT count(*) FROM qa_report WHERE status = 'SUBMITTED'"),
			"returned", count("SELECT count(*) FROM qa_report WHERE status = 'RETURNED'"),
			"items", jdbc.sql("""
					SELECT id, qa_no AS "qaNo", modality, customer_name AS "clientName", serial_no AS "serialNo",
					       CAST(timezone('Asia/Kolkata', submitted_at) AS date) AS day
					FROM qa_report WHERE status = 'SUBMITTED'
					ORDER BY submitted_at NULLS FIRST, id LIMIT 8
					""").query(JsonRow.MAPPER).list());
	}

	private Map<String, Object> failedQa() {
		List<Map<String, Object>> rows = jdbc.sql("""
				WITH latest AS (
				    SELECT DISTINCT ON (a.entity_id) a.entity_id, a.details ->> 'result' AS result,
				           a.details ->> 'testDate' AS day
				    FROM crm_audit a WHERE
				""" + QA_OUTCOME + """
				    ORDER BY a.entity_id, day DESC, a.created_at DESC, a.id DESC
				)
				SELECT e.id, e.modality, e.serial_no AS "serialNo", c.name AS "clientName", q.day, count(*) OVER () AS count
				FROM latest q JOIN equipment e ON e.id = q.entity_id JOIN client c ON c.id = e.client_id
				WHERE q.result = 'FAIL' AND
				""" + SharedSql.VISITED + """
				ORDER BY q.day DESC, e.id LIMIT 8
				""").query(JsonRow.MAPPER).list();
		return Map.of("items", rows, "count", rows.isEmpty() ? 0L : rows.getFirst().get("count"));
	}

	private Map<String, Object> compliance() {
		return Map.of("aerb", jdbc.sql("""
				SELECT e.aerb_status AS status, count(*) FROM equipment e JOIN client c ON c.id = e.client_id
				WHERE
				""" + SharedSql.VISITED + " GROUP BY e.aerb_status").query(JsonRow.MAPPER).list(),
			"nabh", jdbc.sql("""
				SELECT c.id, c.name AS "clientName", event.kind, event.day, count(*) OVER (PARTITION BY event.kind) AS count
				FROM client c CROSS JOIN LATERAL (VALUES
				    ('NABH validity', c.nabh_valid_until), ('NABH assessment', c.nabh_next_assessment)
				) event(kind, day)
				WHERE c.active AND c.nabh_status <> 'NOT_ACCREDITED' AND event.day <= :today + 30
				ORDER BY event.day, c.id, event.kind
				""").param("today", dates.today()).query(JsonRow.MAPPER).list());
	}

	/**
	 * DB-11: test instruments, staff RSO certificates and TLD badges, and licences that have ended or end soon. An
	 * instrument with no validity date counts as expired, as in Compliance. A licence stops alerting once a later one
	 * for the same machine (or, for BECQ's own, the same type) is in force or takes over the day after it ends, so a
	 * renewal that starts later still leaves the gap alerted. Each kind keeps its own first few, with its full count.
	 */
	private List<Map<String, Object>> expiries(LocalDate today, boolean compliancePages, boolean staffPages) {
		return jdbc.sql("""
				WITH alert AS (
				    SELECT 'Instrument calibration' AS kind, i.id, i.name AS who, i.serial_no AS what, i.valid_until AS day
				    FROM instrument i WHERE :compliance AND (i.valid_until IS NULL OR i.valid_until <= :today + :instrumentDays)
				    UNION ALL
				    SELECT 'RSO certificate', s.id, s.name, s.rso_certificate, s.rso_valid_until FROM staff s
				    WHERE :staff AND s.active AND s.rso_valid_until <= :today + :staffDays
				    UNION ALL
				    SELECT 'TLD exchange', s.id, s.name, s.tld_badge, s.tld_next_exchange FROM staff s
				    WHERE :staff AND s.active AND s.tld_next_exchange <= :today + :staffDays
				    UNION ALL
				    SELECT 'Licence', a.id, coalesce(c.name, a.authorisation_type), a.authorisation_type || ' ' || a.certificate_no,
				           a.valid_until
				    FROM becq_authorisation a LEFT JOIN client c ON c.id = a.client_id
				    WHERE :compliance AND a.valid_until <= :today + :licenceDays AND NOT EXISTS (
				        SELECT 1 FROM becq_authorisation n
				        WHERE n.valid_until > a.valid_until AND n.valid_from <= greatest(a.valid_until + 1, :today)
				          AND (n.equipment_id = a.equipment_id
				               OR (a.equipment_id IS NULL AND n.equipment_id IS NULL AND n.authorisation_type = a.authorisation_type)))
				), ranked AS (
				    SELECT *, count(*) OVER (PARTITION BY kind) AS count,
				           row_number() OVER (PARTITION BY kind ORDER BY day NULLS FIRST, id) AS place
				    FROM alert
				)
				SELECT kind, id, who, what, day, count FROM ranked WHERE place <= :each
				ORDER BY day NULLS FIRST, kind, id
				""").param("today", today).param("compliance", compliancePages).param("staff", staffPages)
			.param("instrumentDays", Calibrations.ALERT_DAYS).param("staffDays", STAFF_ALERT_DAYS)
			.param("licenceDays", AuthorisationService.ALERT_DAYS).param("each", 8)
			.query(JsonRow.MAPPER).list();
	}

	private List<Map<String, Object>> activity(SessionUser user) {
		boolean all = Access.has(user, Set.of("ADMIN"));
		boolean team = Access.has(user, TEAM);
		boolean own = Access.has(user, Set.of("ENGINEER"));
		boolean money = Access.has(user, Access.MONEY_READ);
		if (!(team || own || money)) {
			return List.of();
		}
		return jdbc.sql("""
				SELECT a.action, a.entity, a.entity_id AS "recordId", a.created_at AS at, u.full_name AS actor,
				       CASE a.entity
				         WHEN 'CLIENT' THEN c.name WHEN 'EQUIPMENT' THEN e.serial_no WHEN 'VISIT' THEN vr.request_no
				         WHEN 'SERVICE_REQUEST' THEN r.request_no WHEN 'INVOICE' THEN inv.invoice_no
				         WHEN 'RECEIPT' THEN ri.invoice_no WHEN 'QUOTATION' THEN qt.quote_no END AS reference,
				       rc.invoice_id AS "invoiceId"
				FROM crm_audit a LEFT JOIN app_user u ON u.id = a.user_id
				LEFT JOIN client c ON a.entity = 'CLIENT' AND a.entity_id = c.id
				LEFT JOIN equipment e ON a.entity = 'EQUIPMENT' AND a.entity_id = e.id
				LEFT JOIN visit v ON a.entity = 'VISIT' AND a.entity_id = v.id
				LEFT JOIN service_request vr ON v.request_id = vr.id
				LEFT JOIN service_request r ON a.entity = 'SERVICE_REQUEST' AND a.entity_id = r.id
				LEFT JOIN invoice inv ON a.entity = 'INVOICE' AND a.entity_id = inv.id
				LEFT JOIN receipt rc ON a.entity = 'RECEIPT' AND a.entity_id = rc.id
				LEFT JOIN invoice ri ON rc.invoice_id = ri.id
				LEFT JOIN quotation qt ON a.entity = 'QUOTATION' AND a.entity_id = qt.id
				WHERE (:allClients AND c.id IS NOT NULL)
				   OR (:team AND (e.id IS NOT NULL OR vr.id IS NOT NULL OR r.id IS NOT NULL))
				   OR (:own > 0 AND (v.engineer_id = :own OR EXISTS (
				       SELECT 1 FROM visit ov WHERE ov.request_id = r.id AND ov.cancelled_at IS NULL AND ov.engineer_id = :own)))
				   OR (:money AND (inv.id IS NOT NULL OR ri.id IS NOT NULL OR qt.id IS NOT NULL))
				ORDER BY a.created_at DESC, a.id DESC LIMIT 7
				""").param("allClients", all).param("team", team).param("own", own ? user.id() : 0L).param("money", money)
			.query(JsonRow.MAPPER).list();
	}

	private JdbcClient.StatementSpec scoped(String sql, LocalDate from, LocalDate to, Long clientId, String modality) {
		return jdbc.sql(sql).param("from", from).param("to", to)
			.param("clientId", clientId == null ? 0L : clientId).param("modality", modality == null ? "" : modality);
	}

	private JdbcClient.StatementSpec due(String sql) {
		return dates.bind(jdbc.sql(sql));
	}

	private long count(String sql) {
		return jdbc.sql(sql).query(Long.class).single();
	}
}
