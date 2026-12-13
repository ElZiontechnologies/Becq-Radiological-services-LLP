package com.becq.qamanager.scheduler;

import java.sql.Types;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;
import com.becq.qamanager.crm.service.ServiceRequestForm;
import com.becq.qamanager.crm.service.ServiceRequestService;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * SC-01, SC-02, SC-03 and SC-07, in BECQ's order of work, all inside the Scheduler:
 * <ol>
 * <li>The office confirms a date with the hospital and books the visit here. A new request is made through the
 * Service module's own create (the rules of POST /api/requests); the visit itself lives only in this module's tables.</li>
 * <li>Admin or Technical Manager assign the engineer from Staff Management ({@link #assignEngineer}). Only then is
 * the Service module told, through its documented hooks, that the request is Scheduled (date + engineer), and the
 * engineer's visit task is created.</li>
 * </ol>
 * The Scheduler never writes the Service module's tables; other modules read visits through GET /api/scheduler/….
 */
@Service
public class SchedulerService {

	private static final String VISIT = "VISIT";
	private static final int MAX_ROWS = 500;
	private static final int MAX_DAYS = 62;
	/** Request states in which a visit can still be moved or given an engineer. */
	private static final List<String> OPEN = List.of("NEW", "SCHEDULED");

	/**
	 * A visit with its state, worked out from what the Service module records for the request and its machines (never
	 * written here): MISSED (the date passed and no work started), STARTED (work started, nothing finished),
	 * PARTLY_DONE (some machines reported or marked not tested, not all reported), DONE (every machine reported),
	 * BOOKED (still ahead), CANCELLED (this visit was called off) or REQUEST_CANCELLED. Needs :today.
	 */
	private static final String ROW_SQL = """
			SELECT v.id, v.visit_date AS "visitDate", v.engineer_id AS "engineerId", u.full_name AS "engineer",
			       v.version, v.staff_task_ref AS "staffTaskRef",
			       v.cancelled_at AS "cancelledAt", v.cancel_reason AS "cancelReason",
			       r.id AS "requestId", r.request_no AS "requestNo", r.status, r.priority,
			       c.id AS "clientId", c.name AS "clientName", c.city AS "clientCity",
			       w.machines AS "machines", w.reported AS "machinesReported",
			       CASE
			           WHEN v.cancelled_at IS NOT NULL THEN 'CANCELLED'
			           WHEN r.status = 'CANCELLED' THEN 'REQUEST_CANCELLED'
			           WHEN w.items > 0 AND w.reported = w.items THEN 'DONE'
			           WHEN w.reported + w.not_tested > 0 THEN 'PARTLY_DONE'
			           WHEN w.started > 0 OR r.status = 'IN_PROGRESS' THEN 'STARTED'
			           WHEN v.visit_date < CAST(:today AS date) THEN 'MISSED'
			           ELSE 'BOOKED'
			       END AS "state"
			FROM visit v
			JOIN service_request r ON r.id = v.request_id
			JOIN client c ON c.id = r.client_id
			LEFT JOIN app_user u ON u.id = v.engineer_id
			CROSS JOIN LATERAL (
			    SELECT count(DISTINCT i.equipment_id) AS machines, count(*) AS items,
			           count(*) FILTER (WHERE i.item_status = 'REPORT_ISSUED') AS reported,
			           count(*) FILTER (WHERE i.item_status = 'NOT_TESTED') AS not_tested,
			           count(*) FILTER (WHERE i.item_status = 'IN_PROGRESS') AS started
			    FROM service_request_item i
			    WHERE i.request_id = r.id) w
			""";

	private final JdbcClient jdbc;
	private final ServiceRequestService requests;
	private final ObjectProvider<StaffGateway> staff;
	private final CrmAudit audit;
	private final Today today;

	public SchedulerService(JdbcClient jdbc, ServiceRequestService requests, ObjectProvider<StaffGateway> staff,
			CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.requests = requests;
		this.staff = staff;
		this.audit = audit;
		this.today = today;
	}

	/* ---------- Reading ---------- */

	/**
	 * Booked visits whose request is still open; completed and cancelled ones leave the calendar and stay in the
	 * history. Office and managers may narrow it to one engineer, or to 0 for visits with no engineer yet; engineers
	 * always see only their own.
	 */
	public Map<String, Object> calendar(LocalDate from, LocalDate to, Long engineerId, SessionUser user) {
		SchedulerAccess.requireView(user);
		if (to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > MAX_DAYS) {
			throw ApiException.invalid(null, "Choose a period of at most two months");
		}
		Long own = SchedulerAccess.ownOnly(user);
		Long filter = own != null ? own : engineerId;
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("items", jdbc.sql(ROW_SQL + """
				WHERE v.cancelled_at IS NULL AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
				  AND v.visit_date BETWEEN :from AND :to
				  AND (CAST(:engineer AS bigint) IS NULL
				       OR (CAST(:engineer AS bigint) = 0 AND v.engineer_id IS NULL) OR v.engineer_id = :engineer)
				ORDER BY v.visit_date, c.name_norm, v.id""")
			.param("from", from)
			.param("to", to)
			.param("engineer", filter, Types.BIGINT)
			.param("today", today.date())
			.query(JsonRow.MAPPER)
			.list());
		result.put("canBook", SchedulerAccess.canBook(user));
		if (own == null) {
			// Inactive engineers stay in the filter while they still have visits in this period.
			result.put("engineers", jdbc.sql("""
					SELECT u.id, u.full_name AS "name", u.active
					FROM app_user u
					WHERE u.role = :role AND (u.active OR EXISTS (
					    SELECT 1 FROM visit v JOIN service_request r ON r.id = v.request_id
					    WHERE v.engineer_id = u.id AND v.cancelled_at IS NULL
					      AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
					      AND v.visit_date BETWEEN :from AND :to))
					ORDER BY u.full_name, u.id""")
				.param("role", SchedulerAccess.ENGINEER)
				.param("from", from)
				.param("to", to)
				.query(JsonRow.MAPPER)
				.list());
		}
		return result;
	}

	public Map<String, Object> all(String q, SessionUser user) {
		SchedulerAccess.requireView(user);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("items", jdbc.sql(ROW_SQL + """
				WHERE (CAST(:own AS bigint) IS NULL OR v.engineer_id = :own)
				  AND (CAST(:q AS text) IS NULL OR lower(r.request_no) LIKE :q OR c.name_norm LIKE :q
				       OR lower(u.full_name) LIKE :q)
				ORDER BY v.visit_date DESC, v.id DESC
				LIMIT :limit""")
			.param("own", SchedulerAccess.ownOnly(user), Types.BIGINT)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("limit", MAX_ROWS)
			.param("today", today.date())
			.query(JsonRow.MAPPER)
			.list());
		boolean canBook = SchedulerAccess.canBook(user);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> visits = (List<Map<String, Object>>) result.get("items");
		// The engineer's own work status comes from Staff Management, once it is connected.
		StaffGateway gateway = staff.getIfAvailable();
		Map<Long, String> work = gateway == null || visits.isEmpty() ? Map.of()
				: gateway.workStatuses(visits.stream().map((v) -> ((Number) v.get("id")).longValue()).toList());
		for (Map<String, Object> visit : visits) {
			visit.put("canCancel", canBook && visit.get("cancelledAt") == null && OPEN.contains(visit.get("status")));
			visit.put("workStatus", work.get(((Number) visit.get("id")).longValue()));
		}
		result.put("canBook", canBook);
		return result;
	}

	public Map<String, Object> get(long id, SessionUser user) {
		SchedulerAccess.requireView(user);
		Map<String, Object> visit = jdbc.sql(ROW_SQL + """
				WHERE v.id = :id AND (CAST(:own AS bigint) IS NULL OR v.engineer_id = :own)""")
			.param("id", id)
			.param("own", SchedulerAccess.ownOnly(user), Types.BIGINT)
			.param("today", today.date())
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Visit not found"));
		visit.put("history", jdbc.sql("""
				SELECT action, old_date AS "oldDate", new_date AS "newDate", old_engineer AS "oldEngineer",
				       new_engineer AS "newEngineer", reason, warnings, changed_by_name AS "by", changed_at AS "at"
				FROM visit_history
				WHERE visit_id = :id
				ORDER BY id DESC""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		boolean open = visit.get("cancelledAt") == null && OPEN.contains(visit.get("status"));
		visit.put("canChange", open && SchedulerAccess.canBook(user));
		visit.put("canCancel", open && SchedulerAccess.canBook(user));
		visit.put("canAssign", open && SchedulerAccess.canAssign(user));
		return visit;
	}

	/**
	 * The visit booked for a request, for other modules (Service, Client Dashboard, QA & Reports) to show. Empty when
	 * none is booked. Engineers may read only their own.
	 */
	public Optional<Map<String, Object>> forRequest(long requestId, SessionUser user) {
		SchedulerAccess.requireRead(user);
		return jdbc.sql(ROW_SQL + """
				WHERE v.request_id = :requestId AND v.cancelled_at IS NULL
				  AND (CAST(:own AS bigint) IS NULL OR v.engineer_id = :own)""")
			.param("requestId", requestId)
			.param("own", SchedulerAccess.ownOnly(user), Types.BIGINT)
			.param("today", today.date())
			.query(JsonRow.MAPPER)
			.optional();
	}

	/**
	 * Requests that are still waiting for a visit, for the booking form, and whether the user may raise a new request
	 * (the Service module's rule): a Technical Manager books waiting requests only.
	 */
	public Map<String, Object> options(Long requestId, SessionUser user) {
		SchedulerAccess.requireBook(user);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("canRequest", Access.has(user, Access.REQUEST_EDIT));
		// A linked request is listed even when there are more waiting requests than the limit.
		result.put("requests", jdbc.sql("""
				SELECT r.id, r.request_no AS "requestNo", r.priority, c.id AS "clientId", c.name AS "clientName",
				       c.city AS "clientCity",
				       (SELECT count(DISTINCT i.equipment_id) FROM service_request_item i
				        WHERE i.request_id = r.id) AS "machines"
				FROM service_request r
				JOIN client c ON c.id = r.client_id
				WHERE r.status = 'NEW'
				  AND NOT EXISTS (SELECT 1 FROM visit v WHERE v.request_id = r.id AND v.cancelled_at IS NULL)
				ORDER BY (r.id = CAST(:requestId AS bigint)) DESC NULLS LAST, (r.priority = 'URGENT') DESC,
				         r.request_date, r.id
				LIMIT :limit""")
			.param("requestId", requestId, Types.BIGINT)
			.param("limit", MAX_ROWS)
			.query(JsonRow.MAPPER)
			.list());
		return result;
	}

	/** Active engineers, for Staff Management's assign form. */
	public List<Map<String, Object>> engineers(SessionUser user) {
		SchedulerAccess.requireAssign(user);
		return jdbc.sql("""
				SELECT id, full_name AS "name" FROM app_user WHERE active AND role = :role ORDER BY full_name, id""")
			.param("role", SchedulerAccess.ENGINEER)
			.query(JsonRow.MAPPER)
			.list();
	}

	/* ---------- Writing ---------- */

	/**
	 * The office books the date the hospital confirmed, for a waiting request or for machines chosen here. The
	 * request stays NEW in the Service module until an engineer is assigned.
	 */
	@Transactional
	public Map<String, Object> book(BookingForm form, SessionUser user) {
		SchedulerAccess.requireBook(user);
		requireDate(form.visitDate());
		long requestId;
		String requestNo;
		if (form.requestId() != null) {
			requestId = form.requestId();
			requestNo = jdbc.sql("""
					SELECT r.request_no FROM service_request r
					WHERE r.id = :id AND r.status = 'NEW'
					  AND EXISTS (SELECT 1 FROM service_request_item i WHERE i.request_id = r.id)""")
				.param("id", requestId)
				.query(String.class)
				.optional()
				.orElseThrow(() -> ApiException.conflict("requestId", "This request is not waiting for a visit"));
		}
		else {
			// SC-21: a new visit raises a request, which the Service module allows only to its own roles.
			if (!Access.has(user, Access.REQUEST_EDIT)) {
				throw new ApiException(HttpStatus.FORBIDDEN,
						"Your role can't raise a request. Book a waiting request instead", "requestId");
			}
			Map<String, Object> created = createRequest(form, user);
			requestId = ((Number) created.get("id")).longValue();
			requestNo = (String) created.get("requestNo");
		}
		// One visit per request: a second booking, even at the same moment, inserts nothing and is refused.
		long id = jdbc.sql("""
				INSERT INTO visit (request_id, visit_date, created_by)
				VALUES (:requestId, :date, :userId)
				ON CONFLICT (request_id) WHERE cancelled_at IS NULL DO NOTHING
				RETURNING id""")
			.param("requestId", requestId)
			.param("date", form.visitDate())
			.param("userId", user.id())
			.query(Long.class)
			.optional()
			.orElseThrow(() -> ApiException.conflict("requestId",
					"This request already has a visit. Change that visit instead"));
		addHistory(id, "SCHEDULED", null, form.visitDate(), null, null, null, null, user);
		audit.record(user, "CREATE", VISIT, id, Map.of("requestNo", requestNo, "date", form.visitDate().toString()));
		return Map.of("id", id, "requestId", requestId, "requestNo", requestNo, "taskCreated", false);
	}

	/** SC-07: the hospital asked for another date. An assigned engineer keeps the visit and their task moves with it. */
	@Transactional
	public Map<String, Object> change(long id, VisitForm form, SessionUser user) {
		SchedulerAccess.requireBook(user);
		Stored old = lockOpen(id, form.version());
		requireDate(form.visitDate());
		if (form.visitDate().equals(old.date())) {
			throw ApiException.invalid("visitDate", "Choose another date");
		}
		String reason = Checks.text(form.reason(), 500, "reason", "Reason");
		String warnings = null;
		if (old.engineerId() != null) {
			requireFree(old.engineerId(), old.engineer(), form.visitDate(), id);
			warnings = checkWarnings(old.engineerId(), old.engineer(), form.visitDate(), form.acknowledge());
			requests.markRescheduled(old.requestId(), form.visitDate(), old.engineer(), user);
		}
		save(id, form.visitDate(), old.engineerId());
		addHistory(id, "RESCHEDULED", old.date(), form.visitDate(), old.engineer(), old.engineer(), reason, warnings,
				user);
		boolean task = old.engineerId() != null && saveTask(id, old.requestId(), old.requestNo(), old.engineerId(),
				form.visitDate());
		audit.record(user, "UPDATE", VISIT, id, Map.of("from", old.date().toString(), "to", form.visitDate().toString()));
		return Map.of("id", id, "requestNo", old.requestNo(), "taskCreated", task);
	}

	/**
	 * Staff Management assigns or changes the engineer of a booked visit (PRD 13: Admin and Technical Manager
	 * allocate work). The first engineer makes the request Scheduled in the Service module; the engineer's visit task
	 * is created or moved in the same transaction.
	 */
	@Transactional
	public Map<String, Object> assignEngineer(long id, EngineerForm form, SessionUser user) {
		SchedulerAccess.requireAssign(user);
		Stored old = lockOpen(id, form.version());
		Engineer engineer = requireEngineer(form.engineerId());
		if (Objects.equals(engineer.id(), old.engineerId())) {
			throw ApiException.invalid("engineerId", "This engineer is already assigned");
		}
		requireFree(engineer.id(), engineer.name(), old.date(), id);
		String reason = Checks.text(form.reason(), 500, "reason", "Reason");
		String warnings = checkWarnings(engineer.id(), engineer.name(), old.date(), form.acknowledge());
		if (old.engineerId() == null) {
			requests.markScheduled(old.requestId(), old.date(), engineer.name(), user);
		}
		else {
			requests.markRescheduled(old.requestId(), old.date(), engineer.name(), user);
		}
		save(id, old.date(), engineer.id());
		addHistory(id, "REASSIGNED", old.date(), old.date(), old.engineer(), engineer.name(), reason, warnings, user);
		boolean task = saveTask(id, old.requestId(), old.requestNo(), engineer.id(), old.date());
		audit.record(user, "UPDATE", VISIT, id,
				Map.of("from", Objects.requireNonNullElse(old.engineer(), "-"), "to", engineer.name()));
		return Map.of("id", id, "requestNo", old.requestNo(), "taskCreated", task);
	}

	/**
	 * The hospital called the visit off. The visit stays in the history with the reason and the request waits for a new
	 * visit. If an engineer was assigned, the Service module is told through its hook and the engineer's task is
	 * cancelled. The service request itself is not cancelled; that is done in Service.
	 */
	@Transactional
	public Map<String, Object> cancel(long id, CancelForm form, SessionUser user) {
		SchedulerAccess.requireBook(user);
		Stored old = lockOpen(id, form.version());
		String reason = Checks.required(form.reason(), 500, "reason", "Reason");
		if (reason.length() < 10) {
			throw ApiException.invalid("reason", "Write a reason of at least 10 characters");
		}
		if (old.engineerId() != null) {
			requests.markUnscheduled(old.requestId(), user);
			StaffGateway gateway = staff.getIfAvailable();
			if (gateway != null) {
				gateway.cancelVisitTask(id);
			}
		}
		jdbc.sql("""
				UPDATE visit SET cancelled_at = now(), cancel_reason = :reason, cancelled_by = :userId,
				    version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("reason", reason)
			.param("userId", user.id())
			.param("id", id)
			.update();
		addHistory(id, "CANCELLED", old.date(), old.date(), old.engineer(), old.engineer(), reason, null, user);
		audit.record(user, "CANCEL", VISIT, id, Map.of("requestNo", old.requestNo(), "reason", reason));
		return Map.of("id", id, "requestNo", old.requestNo());
	}

	/* ---------- Rules ---------- */

	private record Engineer(long id, String name) {
	}

	private record Stored(long requestId, String requestNo, String status, LocalDate date, Long engineerId,
			String engineer, int version, boolean cancelled) {
	}

	/** A new request for the chosen machines, with the Service module's own checks (POST /api/requests). */
	private Map<String, Object> createRequest(BookingForm form, SessionUser user) {
		if (form.clientId() == null) {
			throw ApiException.invalid("clientId", "Choose a client");
		}
		if (form.equipmentIds() == null || form.equipmentIds().isEmpty()) {
			throw ApiException.invalid("items", "Choose at least one machine");
		}
		String type = form.serviceType() == null ? "QA_TEST" : form.serviceType();
		List<ServiceRequestForm.Item> items = form.equipmentIds()
			.stream()
			.map(equipmentId -> new ServiceRequestForm.Item(equipmentId, type))
			.toList();
		return requests.create(new ServiceRequestForm(form.clientId(), null, form.priority(), form.notes(), items), user);
	}

	private void requireDate(LocalDate date) {
		if (date == null) {
			throw ApiException.invalid("visitDate", "Visit date is required");
		}
		if (date.isBefore(today.date())) {
			throw ApiException.invalid("visitDate", "Visit date can't be in the past");
		}
	}

	private Engineer requireEngineer(Long id) {
		if (id == null) {
			throw ApiException.invalid("engineerId", "Choose an engineer");
		}
		return jdbc.sql("SELECT id, full_name FROM app_user WHERE id = :id AND active AND role = :role")
			.param("id", id)
			.param("role", SchedulerAccess.ENGINEER)
			.query((rs, n) -> new Engineer(rs.getLong("id"), rs.getString("full_name")))
			.optional()
			.orElseThrow(() -> ApiException.invalid("engineerId", "Choose an active engineer"));
	}

	/** One engineer, one visit a day: refuses when the engineer already has another open visit on that date. */
	private void requireFree(long engineerId, String name, LocalDate date, long visitId) {
		jdbc.sql("""
				SELECT c.name || ' (' || r.request_no || ')' FROM visit v
				JOIN service_request r ON r.id = v.request_id
				JOIN client c ON c.id = r.client_id
				WHERE v.engineer_id = :engineer AND v.visit_date = :date AND v.cancelled_at IS NULL AND v.id <> :id
				ORDER BY v.id LIMIT 1""")
			.param("engineer", engineerId)
			.param("date", date)
			.param("id", visitId)
			.query(String.class)
			.optional()
			.ifPresent((where) -> {
				throw ApiException.invalid("engineerId",
						name + " is already assigned on " + date + " at " + where + ". Choose another engineer");
			});
	}

	/** Refuses until the user has seen the certificate warning; returns what they accepted. */
	private String checkWarnings(long engineerId, String name, LocalDate date, Boolean acknowledge) {
		StaffGateway gateway = staff.getIfAvailable();
		if (gateway == null) {
			return null;
		}
		List<String> warnings = gateway.certificateWarnings(engineerId, date);
		if (warnings.isEmpty()) {
			return null;
		}
		String text = String.join(". ", warnings);
		if (!Boolean.TRUE.equals(acknowledge)) {
			throw ApiException.conflict("acknowledge", name + ": " + text);
		}
		return text.length() > 1000 ? text.substring(0, 1000) : text;
	}

	private void save(long id, LocalDate date, Long engineerId) {
		jdbc.sql("""
				UPDATE visit SET visit_date = :date, engineer_id = :engineerId, version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("date", date)
			.param("engineerId", engineerId, Types.BIGINT)
			.param("id", id)
			.update();
	}

	private boolean saveTask(long visitId, long requestId, String requestNo, long engineerId, LocalDate date) {
		StaffGateway gateway = staff.getIfAvailable();
		if (gateway == null) {
			return false;
		}
		String ref = gateway.upsertVisitTask(new StaffGateway.VisitTask(visitId, requestId, requestNo, engineerId, date));
		jdbc.sql("UPDATE visit SET staff_task_ref = :ref WHERE id = :id")
			.param("ref", ref, Types.VARCHAR)
			.param("id", visitId)
			.update();
		return true;
	}

	private void addHistory(long visitId, String action, LocalDate oldDate, LocalDate newDate, String oldEngineer,
			String newEngineer, String reason, String warnings, SessionUser user) {
		jdbc.sql("""
				INSERT INTO visit_history (visit_id, action, old_date, new_date, old_engineer, new_engineer, reason,
				                           warnings, changed_by, changed_by_name)
				VALUES (:visitId, :action, :oldDate, :newDate, :oldEngineer, :newEngineer, :reason, :warnings, :userId,
				        :userName)""")
			.param("visitId", visitId)
			.param("action", action)
			.param("oldDate", oldDate, Types.DATE)
			.param("newDate", newDate)
			.param("oldEngineer", oldEngineer, Types.VARCHAR)
			.param("newEngineer", newEngineer, Types.VARCHAR)
			.param("reason", reason, Types.VARCHAR)
			.param("warnings", warnings, Types.VARCHAR)
			.param("userId", user.id())
			.param("userName", user.name())
			.update();
	}

	/**
	 * Locks this module's visit row and refuses a page opened before someone else's change, or a request whose work has
	 * started or closed. The Service hooks lock their own request row.
	 */
	private Stored lockOpen(long id, Integer version) {
		Stored old = jdbc.sql("""
				SELECT r.id AS request_id, r.request_no, r.status, v.visit_date, v.engineer_id, u.full_name, v.version,
				       v.cancelled_at IS NOT NULL AS cancelled
				FROM visit v
				JOIN service_request r ON r.id = v.request_id
				LEFT JOIN app_user u ON u.id = v.engineer_id
				WHERE v.id = :id
				FOR UPDATE OF v""")
			.param("id", id)
			.query((rs, n) -> new Stored(rs.getLong("request_id"), rs.getString("request_no"), rs.getString("status"),
					rs.getObject("visit_date", LocalDate.class), rs.getObject("engineer_id", Long.class),
					rs.getString("full_name"), rs.getInt("version"), rs.getBoolean("cancelled")))
			.optional()
			.orElseThrow(() -> ApiException.notFound("Visit not found"));
		if (version == null || version != old.version()) {
			throw ApiException.conflict(null, "Someone else changed this visit. Open it again to see the change");
		}
		if (old.cancelled()) {
			throw ApiException.conflict(null, "This visit was cancelled. Book a new visit instead");
		}
		if (!OPEN.contains(old.status())) {
			throw ApiException.conflict(null, "IN_PROGRESS".equals(old.status())
					? "Work on this request has started, so the visit can't be changed"
					: "This request is closed. The visit stays in the history");
		}
		return old;
	}
}
