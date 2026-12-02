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
	private final QaDates dates;

	public CrmLookupService(JdbcClient jdbc, Settings settings, QaDates dates) {
		this.jdbc = jdbc;
		this.settings = settings;
		this.dates = dates;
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
		return dates.bind(jdbc.sql("""
				SELECT (SELECT count(*) FROM client WHERE active) AS "activeClients", machines.*, requests.*
				FROM (SELECT count(*) FILTER (WHERE e.status = 'IN_SERVICE') AS "unitsInService",
				""" + SharedSql.DUE_COUNTS + """
				      FROM equipment e
				      JOIN client c ON c.id = e.client_id
				      WHERE
				""" + SharedSql.VISITED + """
				     ) machines,
				     (SELECT count(*) AS "openRequests", count(*) FILTER (WHERE
				""" + SharedSql.STUCK + """
				      ) AS "stuckRequests"
				      FROM service_request r
				      WHERE r.status IN
				""" + SharedSql.OPEN_STATUSES + """
				     ) requests"""))
			.query(JsonRow.MAPPER)
			.single();
	}

	/** What the forms need from app_setting. */
	public Map<String, Object> settings() {
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("qaFrequencyMonths", settings.qaFrequencyMonths());
		result.put("dueSoonDays", settings.dueSoonDays());
		// Null while not set: QR codes then use the address the page was opened from.
		result.put("publicBaseUrl", settings.publicBaseUrl());
		return result;
	}

	public List<Map<String, Object>> pinCode(String pin) {
		return jdbc.sql("SELECT office, district, state FROM pin_code WHERE pin = :pin ORDER BY office LIMIT 50")
			.param("pin", pin.matches("[0-9]{6}") ? pin : "")
			.query(JsonRow.MAPPER)
			.list();
	}
}
