package com.becq.qamanager.reports;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.becq.qamanager.reports.calculation.Modality;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * The Equipment Register machine a QA report is for: read when a test is started from the machine, to fill the
 * report's front page and check the type, and for the header of the machine's reports page.
 */
@Repository
class ReportMachine {

	/** Report test type for each Equipment Register machine type. */
	static final Map<String, Modality> BY_EQUIPMENT_MODALITY = Map.of(
			"FIXED_RADIOGRAPHY", Modality.FIXED, "MOBILE_PORTABLE_RADIOGRAPHY", Modality.MOBILE, "C_ARM", Modality.CARM,
			"CATH_LAB", Modality.CATH, "MAMMOGRAPHY", Modality.MAMMO, "IOPA", Modality.IOPA, "OPG", Modality.OPG,
			"CBCT", Modality.CBCT, "BMD", Modality.BMD);

	/** One machine with its client. {@code modality} is null for a type QA tests do not cover. */
	record Machine(long id, Modality modality, String make, String model, String serialNo, String aerbEquipmentId,
			BigDecimal maxKvp, BigDecimal maxMas, String room, boolean decommissioned, long clientId, String clientName,
			String clientAddress, String clientCity, String clientGstin, String clientEmail, String contactName,
			String contactPhone, String contactDesignation, String contactEmail) {

		/**
		 * A new report's front page, from the register: the client and its primary contact (CRM) and the machine
		 * (Equipment Register). The engineer fills in the rest.
		 */
		ReportDetails details() {
			return new ReportDetails(null, null, cut(clientName, 200), cut(clientAddress, 1000), cut(clientGstin, 20),
					cut(contactName, 120), cut(contactPhone, 40), cut(contactDesignation, 120),
					cut(contactEmail != null && !contactEmail.isBlank() ? contactEmail : clientEmail, 200), cut(make, 120),
					cut(model, 120), cut(aerbEquipmentId, 80),
					cut(serialNo, 80), number(maxKvp), number(maxMas), null, null, null, null, null, cut(clientCity, 120),
					"Good", null, List.of());
		}
	}

	/** What the machine's reports page shows above the reports. */
	record Header(long id, String modality, String make, String model, String serialNo, String room, String clientName,
			String clientCity) {
	}

	private final JdbcClient jdbc;

	ReportMachine(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	Optional<Machine> find(long id) {
		return jdbc.sql("""
				SELECT e.id, e.modality, e.make, e.model, e.serial_no, e.aerb_equipment_id, e.max_kvp, e.max_mas, e.room,
				       e.status = 'DECOMMISSIONED' AS decommissioned, c.id AS client_id, c.name AS client_name,
				       c.address, c.city, c.district, c.state, c.pin, c.gstin, c.email,
				       k.name AS contact_name, k.phone AS contact_phone, k.designation AS contact_designation,
				       k.email AS contact_email
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
				WHERE e.id = :id""")
			.param("id", id)
			.query((rs, n) -> new Machine(rs.getLong("id"), BY_EQUIPMENT_MODALITY.get(rs.getString("modality")),
					rs.getString("make"), rs.getString("model"), rs.getString("serial_no"), rs.getString("aerb_equipment_id"),
					rs.getBigDecimal("max_kvp"), rs.getBigDecimal("max_mas"), rs.getString("room"),
					rs.getBoolean("decommissioned"), rs.getLong("client_id"), rs.getString("client_name"),
					join(", ", rs.getString("address"), rs.getString("city"), rs.getString("district"),
							join(" - ", rs.getString("state"), rs.getString("pin"))),
					rs.getString("city"), rs.getString("gstin"), rs.getString("email"), rs.getString("contact_name"),
					rs.getString("contact_phone"), rs.getString("contact_designation"), rs.getString("contact_email")))
			.optional();
	}

	Optional<Header> header(long id) {
		return jdbc.sql("""
				SELECT e.id, e.modality, e.make, e.model, e.serial_no, e.room, c.name AS client_name, c.city
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE e.id = :id""")
			.param("id", id)
			.query((rs, n) -> new Header(rs.getLong("id"), rs.getString("modality"), rs.getString("make"),
					rs.getString("model"), rs.getString("serial_no"), rs.getString("room"), rs.getString("client_name"),
					rs.getString("city")))
			.optional();
	}

	private static String join(String glue, String... parts) {
		String joined = Stream.of(parts).filter(p -> p != null && !p.isBlank()).map(String::trim)
			.collect(Collectors.joining(glue));
		return joined.isEmpty() ? null : joined;
	}

	private static String cut(String value, int max) {
		if (value == null || value.isBlank()) {
			return null;
		}
		String trimmed = value.trim();
		return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
	}

	private static String number(BigDecimal value) {
		return value == null ? null : cut(value.stripTrailingZeros().toPlainString(), 20);
	}
}
