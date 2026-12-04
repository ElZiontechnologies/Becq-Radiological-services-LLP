package com.becq.qamanager.crm.client;

import java.sql.Types;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.SharedSql;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Everything that happened, or is planned, at one hospital: one list for the timeline strip and the Timeline tab,
 * so both always show the same. Calls, meetings and notes are kept here; the rest comes from the other CRM tables.
 */
@Service
public class ClientTimelineService {

	private static final Set<String> KINDS = Set.of("CALL", "MEETING", "NOTE");

	/**
	 * One row per event. day is the Indian date it belongs to; until is the day a request closed; planned marks what is
	 * still to come. An overdue QA carries the latest reason recorded for that machine since it fell due.
	 */
	private static final String EVENTS_SQL = """
			SELECT * FROM (
			    SELECT 'MACHINE_ADDED' AS "type", (e.created_at AT TIME ZONE 'Asia/Kolkata')::date AS "day", e.created_at AS "at",
			           e.serial_no AS "title", NULL AS "detail", NULL AS "reason", NULL AS "by", NULL::bigint AS "requestId",
			           e.id AS "equipmentId", NULL::bigint AS "activityId", FALSE AS "planned", NULL::date AS "until",
			           e.modality AS "modality", e.serial_no AS "machine"
			    FROM equipment e WHERE e.client_id = :id
			    UNION ALL
			    SELECT 'REQUEST_RAISED', r.request_date, r.created_at, r.request_no, r.priority, NULL, u.full_name, r.id, NULL, NULL,
			           FALSE, CASE WHEN r.status = 'COMPLETED' THEN (r.completed_at AT TIME ZONE 'Asia/Kolkata')::date
			                       WHEN r.status = 'CANCELLED' THEN (r.updated_at AT TIME ZONE 'Asia/Kolkata')::date END,
			           NULL, NULL
			    FROM service_request r LEFT JOIN app_user u ON u.id = r.created_by WHERE r.client_id = :id
			    UNION ALL
			    SELECT 'REQUEST_COMPLETED', (r.completed_at AT TIME ZONE 'Asia/Kolkata')::date, r.completed_at, r.request_no, NULL, NULL,
			           NULL, r.id, NULL, NULL, FALSE, NULL, NULL, NULL
			    FROM service_request r WHERE r.client_id = :id AND r.status = 'COMPLETED'
			    UNION ALL
			    SELECT 'REQUEST_CANCELLED', (r.updated_at AT TIME ZONE 'Asia/Kolkata')::date, r.updated_at, r.request_no, NULL,
			           r.cancel_reason, NULL, r.id, NULL, NULL, FALSE, NULL, NULL, NULL
			    FROM service_request r WHERE r.client_id = :id AND r.status = 'CANCELLED'
			    UNION ALL
			    SELECT 'VISIT', r.visit_date, NULL, r.request_no, r.visit_engineer, NULL, NULL, r.id, NULL, NULL,
			           r.status = 'SCHEDULED', NULL, NULL, NULL
			    FROM service_request r WHERE r.client_id = :id AND r.visit_date IS NOT NULL AND r.status <> 'CANCELLED'
			    UNION ALL
			    -- Booked in the Scheduler but no engineer yet, so not on the request: read from the Scheduler's visit.
			    SELECT 'VISIT', v.visit_date, NULL, r.request_no, 'engineer to be assigned', NULL, NULL, r.id, NULL, NULL,
			           TRUE, NULL, NULL, NULL
			    FROM visit v JOIN service_request r ON r.id = v.request_id
			    WHERE r.client_id = :id AND v.cancelled_at IS NULL AND r.visit_date IS NULL AND r.status = 'NEW'
			    UNION ALL
			    SELECT 'REPORT_ISSUED', i.report_date, NULL, i.ulr_no, NULL, NULL, NULL, r.id, e.id, NULL, FALSE, NULL, e.modality,
			           e.serial_no
			    FROM service_request_item i
			    JOIN service_request r ON r.id = i.request_id
			    JOIN equipment e ON e.id = i.equipment_id
			    WHERE r.client_id = :id AND i.item_status = 'REPORT_ISSUED'
			    UNION ALL
			    SELECT 'NOT_TESTED', (COALESCE(a.created_at, r.updated_at) AT TIME ZONE 'Asia/Kolkata')::date,
			           COALESCE(a.created_at, r.updated_at), r.request_no, NULL, i.not_tested_reason, u.full_name, r.id, e.id, NULL,
			           FALSE, NULL, e.modality, e.serial_no
			    FROM service_request_item i
			    JOIN service_request r ON r.id = i.request_id
			    JOIN equipment e ON e.id = i.equipment_id
			    LEFT JOIN LATERAL (
			        SELECT a.created_at, a.user_id FROM crm_audit a
			        WHERE a.entity = 'SERVICE_REQUEST' AND a.entity_id = r.id AND a.action = 'ITEM'
			          AND a.details ->> 'to' = 'NOT_TESTED' AND (a.details ->> 'equipmentId')::bigint = e.id
			        ORDER BY a.created_at DESC LIMIT 1) a ON TRUE
			    LEFT JOIN app_user u ON u.id = a.user_id
			    WHERE r.client_id = :id AND i.item_status = 'NOT_TESTED'
			    UNION ALL
			    SELECT 'ACTIVITY', t.activity_date, t.created_at, t.body, t.kind, NULL, u.full_name, NULL, e.id, t.id, NOT t.done,
			           NULL, e.modality, e.serial_no
			    FROM client_activity t
			    LEFT JOIN equipment e ON e.id = t.equipment_id
			    LEFT JOIN app_user u ON u.id = t.created_by
			    WHERE t.client_id = :id
			    UNION ALL
			    SELECT 'QA_DUE', e.next_due_date, NULL, e.serial_no, o.request_no,
			           CASE WHEN e.next_due_date < :today THEN why.body END, NULL, o.id, e.id, NULL,
			           e.next_due_date >= :today, NULL, e.modality, e.serial_no
			    FROM equipment e
			    LEFT JOIN LATERAL (
			        SELECT r.id, r.request_no FROM service_request_item i JOIN service_request r ON r.id = i.request_id
			        WHERE i.equipment_id = e.id AND i.service_type = 'QA_TEST' AND r.status IN
			""" + SharedSql.OPEN_STATUSES + " AND " + SharedSql.UNFINISHED_ITEM + """
			        LIMIT 1) o ON TRUE
			    LEFT JOIN LATERAL (
			        SELECT x.body FROM (
			            SELECT t.body, t.created_at FROM client_activity t
			            WHERE t.equipment_id = e.id AND t.activity_date >= e.next_due_date - 31
			            UNION ALL
			            SELECT i.not_tested_reason, r.updated_at FROM service_request_item i
			            JOIN service_request r ON r.id = i.request_id
			            WHERE i.equipment_id = e.id AND i.item_status = 'NOT_TESTED' AND r.request_date >= e.next_due_date - 31
			        ) x ORDER BY x.created_at DESC LIMIT 1) why ON TRUE
			    WHERE e.client_id = :id AND e.status <> 'DECOMMISSIONED' AND e.next_due_date IS NOT NULL
			    UNION ALL
			    SELECT 'NABH_ASSESSMENT', c.nabh_next_assessment, NULL, c.nabh_no, NULL, NULL, NULL, NULL, NULL, NULL,
			           c.nabh_next_assessment >= :today, NULL, NULL, NULL
			    FROM client c WHERE c.id = :id AND c.nabh_next_assessment IS NOT NULL AND c.nabh_status <> 'NOT_ACCREDITED'
			) events
			ORDER BY "day" DESC, "at" DESC NULLS LAST
			LIMIT 500""";

	private final JdbcClient jdbc;
	private final QaDates dates;
	private final CrmAudit audit;
	private final ClientService clients;

	public ClientTimelineService(JdbcClient jdbc, QaDates dates, CrmAudit audit, ClientService clients) {
		this.jdbc = jdbc;
		this.dates = dates;
		this.audit = audit;
		this.clients = clients;
	}

	/** {"today", "items"}: newest first; a new client has none yet. An unknown client is a 404. */
	public Map<String, Object> timeline(long clientId) {
		if (jdbc.sql("SELECT count(*) FROM client WHERE id = :id").param("id", clientId).query(Long.class).single() == 0) {
			throw ApiException.notFound("Client not found");
		}
		List<Map<String, Object>> items = jdbc.sql(EVENTS_SQL)
			.param("id", clientId)
			.param("today", dates.today())
			.query(JsonRow.MAPPER)
			.list();
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("today", dates.today().toString());
		result.put("items", items);
		return result;
	}

	@Transactional
	public long addActivity(long clientId, ActivityForm form, SessionUser user) {
		Access.require(user, Access.CLIENT_WORK);
		clients.requireActive(clientId);
		String kind = Checks.oneOf(KINDS, form.kind(), "kind", "Type");
		boolean planned = Boolean.TRUE.equals(form.planned());
		LocalDate date = Checks.date(form.date(), "date", "Date");
		if (date == null) {
			throw ApiException.invalid("date", "Date is required");
		}
		if (planned && kind.equals("NOTE")) {
			throw ApiException.invalid("kind", "A follow-up is a call or a meeting");
		}
		if (planned && date.isBefore(dates.today())) {
			throw ApiException.invalid("date", "A follow-up is planned for today or later");
		}
		if (!planned && date.isAfter(dates.today())) {
			throw ApiException.invalid("date", "This date is in the future. Choose \"Schedule for later\" to plan it");
		}
		String body = Checks.required(form.body(), 2000, "body", "Message");
		if (form.equipmentId() != null && jdbc.sql("SELECT count(*) FROM equipment WHERE id = :id AND client_id = :clientId")
			.param("id", form.equipmentId())
			.param("clientId", clientId)
			.query(Long.class)
			.single() == 0) {
			throw ApiException.invalid("equipmentId", "This machine belongs to another client");
		}
		long id = jdbc.sql("""
				INSERT INTO client_activity (client_id, equipment_id, kind, activity_date, body, done, created_by)
				VALUES (:clientId, :equipmentId, :kind, :date, :body, :done, :userId)
				RETURNING id""")
			.param("clientId", clientId)
			.param("equipmentId", form.equipmentId(), Types.BIGINT)
			.param("kind", kind)
			.param("date", date)
			.param("body", body)
			.param("done", !planned)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		audit.record(user, "ACTIVITY", CrmAudit.CLIENT, clientId, Map.of("activityId", id, "kind", kind, "planned", planned));
		return id;
	}

	/** A follow-up that has been done. */
	@Transactional
	public void markDone(long clientId, long activityId, SessionUser user) {
		Access.require(user, Access.CLIENT_WORK);
		Boolean done = jdbc.sql("SELECT done FROM client_activity WHERE id = :id AND client_id = :clientId FOR UPDATE")
			.param("id", activityId)
			.param("clientId", clientId)
			.query(Boolean.class)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Activity not found"));
		if (done) {
			throw ApiException.conflict(null, "This is already done");
		}
		jdbc.sql("UPDATE client_activity SET done = TRUE, done_at = now() WHERE id = :id").param("id", activityId).update();
		audit.record(user, "ACTIVITY_DONE", CrmAudit.CLIENT, clientId, Map.of("activityId", activityId));
	}
}
