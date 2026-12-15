package com.becq.qamanager.scheduler;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * SC-05, SC-25. Reads the due dates the Equipment Register keeps; never works them out or changes them. A machine that
 * has never had a QA test has no due date and is due now, so it is listed in every window. Booking a machine from here
 * opens the Scheduler's own booking form; the Service module refuses a second open QA request for it.
 */
@Service
public class RenewalPlanner {

	private static final Set<Integer> WINDOWS = Set.of(30, 60, 90);
	private static final int MAX_ROWS = 1000;

	private final JdbcClient jdbc;
	private final Today today;

	public RenewalPlanner(JdbcClient jdbc, Today today) {
		this.jdbc = jdbc;
		this.today = today;
	}

	/** Machines due within the window, never tested and overdue ones first, grouped by the client's city. */
	public Map<String, Object> plan(int days, SessionUser user) {
		SchedulerAccess.requireBook(user);
		if (!WINDOWS.contains(days)) {
			throw ApiException.invalid("days", "Choose 30, 60 or 90 days");
		}
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT e.id, e.modality, e.make, e.model, e.serial_no AS "serialNo", e.room,
				       e.last_qa_date AS "lastQaDate", e.next_due_date AS "nextDueDate", e.status,
				       e.next_due_date - CAST(:today AS date) AS "daysLeft",
				       c.id AS "clientId", c.name AS "clientName", c.city AS "clientCity",
				       o.id AS "openRequestId", o.request_no AS "openRequest", o.status AS "openStatus",
				       ov.id AS "visitId", ov.visit_date AS "visitDate", lu.ulr_no AS "ulrNo",
				       -- Who the reminder goes to, as on the ULR page: the primary contact, else the client's number / mail.
				       k.name AS "contactName", COALESCE(NULLIF(k.phone, ''), c.phone) AS "contactPhone",
				       COALESCE(NULLIF(k.email, ''), c.email) AS "contactEmail",
				       count(*) OVER () AS total
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				LEFT JOIN LATERAL (
				    SELECT r.id, r.request_no, r.status
				    FROM service_request_item i
				    JOIN service_request r ON r.id = i.request_id
				    WHERE i.equipment_id = e.id AND i.service_type = 'QA_TEST'
				      AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
				    ORDER BY r.id
				    LIMIT 1) o ON TRUE
				-- The open visit this machine is on (a request can be split over several visits).
				LEFT JOIN LATERAL (
				    SELECT v.id, v.visit_date
				    FROM visit_machine vm
				    JOIN service_request_item vi ON vi.id = vm.request_item_id
				    JOIN visit v ON v.id = vm.visit_id
				    WHERE vm.open AND vi.request_id = o.id AND vi.equipment_id = e.id
				    ORDER BY v.visit_date, v.id
				    LIMIT 1) ov ON TRUE
				-- The ULR number of the machine's last QA report.
				LEFT JOIN LATERAL (
				    SELECT i.ulr_no
				    FROM service_request_item i
				    WHERE i.equipment_id = e.id AND i.service_type = 'QA_TEST' AND i.ulr_no IS NOT NULL
				    ORDER BY i.report_date DESC NULLS LAST, i.id DESC
				    LIMIT 1) lu ON TRUE
				LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
				WHERE e.status <> 'DECOMMISSIONED' AND c.active AND (e.next_due_date IS NULL OR e.next_due_date <= :until)
				ORDER BY lower(btrim(c.city)), e.next_due_date NULLS FIRST, e.id
				LIMIT :limit""")
			.param("today", today.date())
			.param("until", today.date().plusDays(days))
			.param("limit", MAX_ROWS)
			.query(JsonRow.MAPPER)
			.list();
		Object total = rows.isEmpty() ? 0 : rows.getFirst().get("total");
		// "Erode" and "erode " are the same city.
		Map<String, Map<String, Object>> cities = new LinkedHashMap<>();
		for (Map<String, Object> row : rows) {
			row.remove("total");
			String city = String.valueOf(row.get("clientCity")).strip();
			Map<String, Object> group = cities.computeIfAbsent(city.toLowerCase(Locale.ROOT), key -> {
				Map<String, Object> created = new LinkedHashMap<>();
				created.put("city", city);
				created.put("machines", new ArrayList<Map<String, Object>>());
				return created;
			});
			machinesOf(group).add(row);
		}
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("days", days);
		result.put("total", total);
		result.put("canBook", SchedulerAccess.canBook(user));
		result.put("cities", List.copyOf(cities.values()));
		return result;
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> machinesOf(Map<String, Object> group) {
		return (List<Map<String, Object>>) group.get("machines");
	}
}
