package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.common.Like;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * What the add-certificate form offers, read only: the hospitals, then one hospital's machines with their SRF number
 * and their open ULRs. A ULR is open while its machine's next QA date (set by that report) has not passed; one
 * without a next QA date yet counts as open. The most recent ULR comes first.
 */
@Service
public class AuthorisationPicker {

	private static final int MAX_CLIENTS = 20;

	private final JdbcClient jdbc;
	private final IndiaToday today;

	public AuthorisationPicker(JdbcClient jdbc, IndiaToday today) {
		this.jdbc = jdbc;
		this.today = today;
	}

	/** Active hospitals with at least one machine in use, whose name, city or SRF number contains the search. */
	public List<Map<String, Object>> clients(String search) {
		return jdbc.sql("""
				SELECT c.id, c.name, c.city, c.srf_no, count(e.id) AS machines
				FROM client c
				JOIN equipment e ON e.client_id = c.id AND e.status <> 'DECOMMISSIONED'
				WHERE c.active AND (:all OR c.name ILIKE :like OR coalesce(c.city, '') ILIKE :like
				                    OR coalesce(c.srf_no, '') ILIKE :like)
				GROUP BY c.id
				ORDER BY c.name, c.id
				LIMIT :max""")
			.param("all", Like.blank(search))
			.param("like", Like.containing(search))
			.param("max", MAX_CLIENTS)
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("id", rs.getLong("id"));
				m.put("name", rs.getString("name"));
				m.put("city", rs.getString("city"));
				m.put("srfNo", rs.getString("srf_no"));
				m.put("machines", rs.getLong("machines"));
				return m;
			})
			.list();
	}

	/**
	 * The hospital's machines in use, each with its open ULRs (most recent first) and the SRF number of the most
	 * recent one, or the hospital's SRF number when it has none. A ULR that already has a certificate says so.
	 */
	public Map<String, Object> machines(long clientId) {
		Map<String, Object> client = jdbc.sql("SELECT id, name, srf_no FROM client WHERE id = :id")
			.param("id", clientId)
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("id", rs.getLong("id"));
				m.put("name", rs.getString("name"));
				m.put("srfNo", rs.getString("srf_no"));
				return m;
			})
			.optional()
			.orElseThrow(() -> com.becq.qamanager.compliance.common.ComplianceException.notFound("Hospital"));

		Map<Long, Map<String, Object>> machines = new LinkedHashMap<>();
		jdbc.sql("""
				SELECT id, modality, make, model, serial_no, room, aerb_equipment_id, status
				FROM equipment
				WHERE client_id = :id AND status <> 'DECOMMISSIONED'
				ORDER BY modality, serial_no, id""")
			.param("id", clientId)
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("id", rs.getLong("id"));
				m.put("modality", rs.getString("modality"));
				m.put("make", rs.getString("make"));
				m.put("model", rs.getString("model"));
				m.put("serialNo", rs.getString("serial_no"));
				m.put("room", rs.getString("room"));
				m.put("aerbEquipmentId", rs.getString("aerb_equipment_id"));
				m.put("status", rs.getString("status"));
				m.put("srfNo", client.get("srfNo"));
				m.put("ulrs", new ArrayList<Map<String, Object>>());
				return m;
			})
			.list()
			.forEach(m -> machines.put((Long) m.get("id"), m));

		jdbc.sql("""
				SELECT i.id, i.equipment_id, i.ulr_no, i.test_date, i.report_date, i.next_due_date, r.request_no,
				       EXISTS (SELECT 1 FROM becq_authorisation a
				               WHERE a.request_item_id = i.id OR upper(a.certificate_no) = upper(btrim(i.ulr_no))) AS certified
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				JOIN equipment e ON e.id = i.equipment_id
				WHERE e.client_id = :id AND e.status <> 'DECOMMISSIONED'
				  AND i.ulr_no IS NOT NULL AND btrim(i.ulr_no) <> ''
				  AND r.status <> 'CANCELLED' AND i.item_status <> 'NOT_TESTED'
				  AND (i.next_due_date IS NULL OR i.next_due_date >= :today)
				ORDER BY coalesce(i.test_date, i.report_date, r.request_date) DESC, i.id DESC""")
			.param("id", clientId)
			.param("today", today.date())
			.query((rs, n) -> {
				Map<String, Object> u = new LinkedHashMap<>();
				u.put("requestItemId", rs.getLong("id"));
				u.put("equipmentId", rs.getLong("equipment_id"));
				u.put("ulrNo", rs.getString("ulr_no").strip());
				u.put("testDate", rs.getObject("test_date", LocalDate.class));
				u.put("nextDueDate", rs.getObject("next_due_date", LocalDate.class));
				u.put("srfNo", rs.getString("request_no"));
				u.put("certified", rs.getBoolean("certified"));
				return u;
			})
			.list()
			.forEach(u -> {
				Map<String, Object> m = machines.get((Long) u.get("equipmentId"));
				if (m == null) {
					return;
				}
				@SuppressWarnings("unchecked")
				List<Map<String, Object>> ulrs = (List<Map<String, Object>>) m.get("ulrs");
				// The machine's SRF number is the one on its most recent ULR's request.
				if (ulrs.isEmpty() && u.get("srfNo") != null) {
					m.put("srfNo", u.get("srfNo"));
				}
				ulrs.add(u);
			});

		Map<String, Object> out = new LinkedHashMap<>(client);
		out.put("machines", new ArrayList<>(machines.values()));
		return out;
	}
}
