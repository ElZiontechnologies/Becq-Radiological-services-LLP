package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.reports.calculation.Modality;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * What the QA test form offers in its drop-downs, read from the registers so a test names a client, machine, request,
 * engineer and instrument exactly as they are recorded: the active clients, the machines of the test's type, the open
 * requests, the engineers and the calibration instruments. Nothing here is written; the form only copies values in.
 */
@Repository
class ReportChoices {

	record Client(long id, String name, String address, String city, String gstin, String email, String contactName,
			String contactPhone, String contactDesignation, String contactEmail) {
	}

	record Machine(long id, long clientId, String clientName, String make, String model, String serialNo,
			String aerbEquipmentId, String maxKvp, String maxMas, String room) {
	}

	record Request(String requestNo, LocalDate requestDate, long clientId, String clientName) {
	}

	record Instrument(long id, String name, String make, String model, String serialNo, LocalDate validUntil) {
	}

	record Choices(List<Client> clients, List<Machine> machines, List<Request> requests, List<String> engineers,
			List<Instrument> instruments) {
	}

	private final JdbcClient jdbc;

	ReportChoices(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	Choices forModality(Modality modality) {
		List<String> types = ReportMachine.BY_EQUIPMENT_MODALITY.entrySet().stream()
			.filter(e -> e.getValue() == modality).map(Map.Entry::getKey).toList();
		return new Choices(clients(), machines(types), requests(), engineers(), instruments());
	}

	/** Active clients, with the address as one line (as a report prints it) and the primary contact. */
	private List<Client> clients() {
		return jdbc.sql("""
				SELECT c.id, c.name, c.address, c.city, c.district, c.state, c.pin, c.gstin, c.email,
				       k.name AS contact_name, k.phone AS contact_phone, k.designation AS contact_designation,
				       k.email AS contact_email
				FROM client c
				LEFT JOIN LATERAL (SELECT name, phone, designation, email FROM client_contact
				                   WHERE client_id = c.id ORDER BY is_primary DESC, id LIMIT 1) k ON TRUE
				WHERE c.active
				ORDER BY c.name, c.city, c.id""")
			.query((rs, n) -> new Client(rs.getLong("id"), rs.getString("name"),
					join(", ", rs.getString("address"), rs.getString("city"), rs.getString("district"),
							join(" - ", rs.getString("state"), rs.getString("pin"))),
					rs.getString("city"), rs.getString("gstin"), rs.getString("email"), rs.getString("contact_name"),
					rs.getString("contact_phone"), rs.getString("contact_designation"),
					rs.getString("contact_email") != null ? rs.getString("contact_email") : rs.getString("email")))
			.list();
	}

	/** Machines of the test's type that are still in service, at active clients. */
	private List<Machine> machines(List<String> types) {
		if (types.isEmpty()) {
			return List.of();
		}
		return jdbc.sql("""
				SELECT e.id, c.id AS client_id, c.name AS client_name, e.make, e.model, e.serial_no, e.aerb_equipment_id,
				       e.max_kvp, e.max_mas, e.room
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE e.modality IN (:types) AND e.status <> 'DECOMMISSIONED' AND c.active
				ORDER BY c.name, e.serial_no, e.id""")
			.param("types", types)
			.query((rs, n) -> new Machine(rs.getLong("id"), rs.getLong("client_id"), rs.getString("client_name"),
					rs.getString("make"), rs.getString("model"), rs.getString("serial_no"), rs.getString("aerb_equipment_id"),
					number(rs.getBigDecimal("max_kvp")), number(rs.getBigDecimal("max_mas")), rs.getString("room")))
			.list();
	}

	/** Requests still open: the visit a QA test is done on. */
	private List<Request> requests() {
		return jdbc.sql("""
				SELECT r.request_no, r.request_date, c.id AS client_id, c.name AS client_name
				FROM service_request r
				JOIN client c ON c.id = r.client_id
				WHERE r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
				ORDER BY r.request_date DESC, r.id DESC""")
			.query((rs, n) -> new Request(rs.getString("request_no"), rs.getObject("request_date", LocalDate.class),
					rs.getLong("client_id"), rs.getString("client_name")))
			.list();
	}

	/** The staff who test: engineers, the Technical Manager and administrators. */
	private List<String> engineers() {
		return jdbc.sql("""
				SELECT DISTINCT full_name FROM app_user
				WHERE active AND role IN ('ENGINEER', 'TECHNICAL_MANAGER', 'ADMIN') AND btrim(coalesce(full_name, '')) <> ''
				ORDER BY full_name""")
			.query(String.class)
			.list();
	}

	/**
	 * The calibration instruments on the compliance register that are in calibration today (India), with their
	 * certificate's valid-until date. An instrument with no valid-until date or an expired one is not offered.
	 */
	private List<Instrument> instruments() {
		return jdbc.sql("""
				SELECT id, name, make, model, serial_no, valid_until FROM instrument
				WHERE valid_until >= CAST(timezone('Asia/Kolkata', now()) AS date)
				ORDER BY name, serial_no, id""")
			.query((rs, n) -> new Instrument(rs.getLong("id"), rs.getString("name"), rs.getString("make"), rs.getString("model"),
					rs.getString("serial_no"), rs.getObject("valid_until", LocalDate.class)))
			.list();
	}

	private static String join(String glue, String... parts) {
		String joined = java.util.stream.Stream.of(parts).filter(p -> p != null && !p.isBlank()).map(String::trim)
			.collect(java.util.stream.Collectors.joining(glue));
		return joined.isEmpty() ? null : joined;
	}

	private static String number(java.math.BigDecimal value) {
		return value == null ? null : value.stripTrailingZeros().toPlainString();
	}
}
