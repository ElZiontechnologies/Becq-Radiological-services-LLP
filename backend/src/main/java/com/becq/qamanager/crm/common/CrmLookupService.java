package com.becq.qamanager.crm.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class CrmLookupService {

	private final JdbcClient jdbc;
	private final Settings settings;
	private final Today today;

	public CrmLookupService(JdbcClient jdbc, Settings settings, Today today) {
		this.jdbc = jdbc;
		this.settings = settings;
		this.today = today;
	}

	/** Top 6 of each kind for the Ctrl+K palette. */
	public Map<String, Object> search(String q) {
		Map<String, Object> result = new LinkedHashMap<>();
		String like = Checks.like(q);
		if (like == null || q.strip().length() < 2) {
			result.put("clients", List.of());
			result.put("equipment", List.of());
			result.put("requests", List.of());
			return result;
		}
		result.put("clients", jdbc.sql("""
				SELECT id, client_code AS "clientCode", name, city, active
				FROM client
				WHERE name_norm LIKE :q OR lower(city) LIKE :q OR lower(gstin) LIKE :q OR lower(client_code) LIKE :q
				ORDER BY active DESC, name_norm
				LIMIT 6""")
			.param("q", like)
			.query(JsonRow.MAPPER)
			.list());
		String serial = Checks.like(Checks.normSerial(q));
		result.put("equipment", serial == null ? List.of() : jdbc.sql("""
				SELECT e.id, e.modality, e.serial_no AS "serialNo", c.name AS "clientName"
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE lower(e.serial_norm) LIKE :serial
				   OR regexp_replace(lower(e.aerb_equipment_id), '[[:space:]/-]', '', 'g') LIKE :serial
				ORDER BY e.serial_norm
				LIMIT 6""")
			.param("serial", serial)
			.query(JsonRow.MAPPER)
			.list());
		result.put("requests", jdbc.sql("""
				SELECT r.id, r.request_no AS "requestNo", r.status, c.name AS "clientName"
				FROM service_request r
				JOIN client c ON c.id = r.client_id
				WHERE lower(r.request_no) LIKE :q
				ORDER BY r.id DESC
				LIMIT 6""")
			.param("q", like)
			.query(JsonRow.MAPPER)
			.list());
		return result;
	}

	/** Machines of inactive clients are left out: BECQ no longer visits them. */
	public Map<String, Object> summary() {
		return jdbc.sql("""
				SELECT (SELECT count(*) FROM client WHERE active) AS "activeClients",
				       m.in_service AS "unitsInService", m.overdue AS "overdue", m.due_soon AS "dueSoon", m.no_qa AS "noQa",
				       r.open_count AS "openRequests", r.stuck_count AS "stuckRequests"
				FROM (SELECT count(*) FILTER (WHERE e.status = 'IN_SERVICE') AS in_service,
				             count(*) FILTER (WHERE e.next_due_date < :today) AS overdue,
				             count(*) FILTER (WHERE e.next_due_date BETWEEN :today AND :soon) AS due_soon,
				             count(*) FILTER (WHERE e.next_due_date IS NULL) AS no_qa
				      FROM equipment e
				      JOIN client c ON c.id = e.client_id
				      WHERE e.status <> 'DECOMMISSIONED' AND c.active) m,
				     (SELECT count(*) AS open_count,
				             count(*) FILTER (WHERE (status = 'NEW' AND request_date < :stuckBefore)
				                                 OR (status = 'SCHEDULED' AND visit_date < :today)) AS stuck_count
				      FROM service_request
				      WHERE status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')) r""")
			.param("today", today.date())
			.param("soon", today.date().plusDays(settings.dueSoonDays()))
			.param("stuckBefore", today.date().minusDays(7))
			.query(JsonRow.MAPPER)
			.single();
	}

	/** What the forms need from app_setting. */
	public Map<String, Object> settings() {
		return Map.of("qaFrequencyMonths", settings.qaFrequencyMonths(), "dueSoonDays", settings.dueSoonDays());
	}

	public List<Map<String, Object>> pinCode(String pin) {
		return jdbc.sql("SELECT office, district, state FROM pin_code WHERE pin = :pin ORDER BY office LIMIT 50")
			.param("pin", pin.matches("[0-9]{6}") ? pin : "")
			.query(JsonRow.MAPPER)
			.list();
	}
}
