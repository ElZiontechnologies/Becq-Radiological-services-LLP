package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.reports.calculation.Modality;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * The Scheduler visit a QA test is done on: the visit booked (not cancelled) for the open service request that has the
 * machine's QA test still to report. A machine is open on one request at most, and a request has one visit that is not
 * cancelled, so a machine has at most one such visit; it is the request the report is later recorded on in the ULR
 * register.
 */
@Component
class VisitLink {

	/** A visit with the engineer it is assigned to (null: not assigned yet) and its request. */
	record Visit(long id, Long engineerId, String engineerName, LocalDate visitDate, String requestNo,
			LocalDate requestDate) {
	}

	/** A machine to test on one of the engineer's visits. */
	record Assigned(long visitId, LocalDate visitDate, String requestNo, long equipmentId, Modality modality,
			String clientName, String clientCity, String make, String model, String serialNo, String room) {
	}

	private static final String OPEN_QA_VISITS = """
			FROM service_request_item i
			JOIN service_request r ON r.id = i.request_id
			-- The open visit this machine is on: a request can be split over several visits, one a day.
			JOIN visit_machine vm ON vm.request_item_id = i.id AND vm.open
			JOIN visit v ON v.id = vm.visit_id AND v.cancelled_at IS NULL
			JOIN equipment e ON e.id = i.equipment_id
			JOIN client c ON c.id = e.client_id
			LEFT JOIN app_user u ON u.id = v.engineer_id
			WHERE i.service_type = 'QA_TEST' AND i.item_status IN ('PENDING', 'IN_PROGRESS')
			  AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
			""";

	private final JdbcClient jdbc;

	VisitLink(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** The visit the machine's QA test is booked on, if one is booked. */
	Optional<Visit> forMachine(long equipmentId) {
		return jdbc.sql("""
				SELECT v.id, v.engineer_id, u.full_name, v.visit_date, r.request_no, r.request_date
				""" + OPEN_QA_VISITS + """
				  AND i.equipment_id = :equipmentId
				ORDER BY r.request_date, r.id
				LIMIT 1""")
			.param("equipmentId", equipmentId)
			.query((rs, n) -> new Visit(rs.getLong("id"), rs.getObject("engineer_id", Long.class),
					rs.getString("full_name"), rs.getObject("visit_date", LocalDate.class), rs.getString("request_no"),
					rs.getObject("request_date", LocalDate.class)))
			.optional();
	}

	/** A visit by id, cancelled or not, with the engineer it is assigned to now. */
	Optional<Visit> find(long visitId) {
		return jdbc.sql("""
				SELECT v.id, v.engineer_id, u.full_name, v.visit_date, r.request_no, r.request_date
				FROM visit v
				JOIN service_request r ON r.id = v.request_id
				LEFT JOIN app_user u ON u.id = v.engineer_id
				WHERE v.id = :id""")
			.param("id", visitId)
			.query((rs, n) -> new Visit(rs.getLong("id"), rs.getObject("engineer_id", Long.class),
					rs.getString("full_name"), rs.getObject("visit_date", LocalDate.class), rs.getString("request_no"),
					rs.getObject("request_date", LocalDate.class)))
			.optional();
	}

	/** The machines of a type the engineer is to test on their visits, earliest visit first. */
	List<Assigned> assignedTo(long engineerId, Modality modality) {
		List<String> types = ReportMachine.BY_EQUIPMENT_MODALITY.entrySet().stream()
			.filter(e -> modality == null || e.getValue() == modality).map(Map.Entry::getKey).toList();
		return jdbc.sql("""
				SELECT v.id AS visit_id, v.visit_date, r.request_no, e.id AS equipment_id, e.modality, c.name AS client_name,
				       c.city, e.make, e.model, e.serial_no, e.room
				""" + OPEN_QA_VISITS + """
				  AND v.engineer_id = :engineerId AND e.modality IN (:types) AND e.status <> 'DECOMMISSIONED'
				ORDER BY v.visit_date, c.name, e.serial_no, e.id""")
			.param("engineerId", engineerId)
			.param("types", types)
			.query((rs, n) -> new Assigned(rs.getLong("visit_id"), rs.getObject("visit_date", LocalDate.class),
					rs.getString("request_no"), rs.getLong("equipment_id"),
					ReportMachine.BY_EQUIPMENT_MODALITY.get(rs.getString("modality")), rs.getString("client_name"),
					rs.getString("city"), rs.getString("make"), rs.getString("model"), rs.getString("serial_no"),
					rs.getString("room")))
			.list();
	}
}
