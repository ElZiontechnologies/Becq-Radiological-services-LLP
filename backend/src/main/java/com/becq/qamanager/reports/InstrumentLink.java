package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * The instruments of a report as the instrument register has them. A report names an instrument by its register row;
 * its name, serial no., make and valid-until date are copied from the register, never taken from the form, so a report
 * can only name an instrument the laboratory has, with its real calibration validity.
 */
@Component
class InstrumentLink {

	private record Registered(long id, String name, String serialNo, String make, LocalDate validUntil) {
	}

	private final JdbcClient jdbc;

	InstrumentLink(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * The details with every instrument filled from the register. A row with no register id, or with one the register
	 * no longer has, is kept without an id and with nothing but its name, so the report cannot be submitted with it.
	 */
	ReportDetails fromRegister(ReportDetails d) {
		List<Long> ids = d.instruments().stream().map(ReportDetails.Instrument::instrumentId)
			.filter(java.util.Objects::nonNull).distinct().toList();
		Map<Long, Registered> found = ids.isEmpty() ? Map.of() : jdbc.sql("""
				SELECT id, name, serial_no, make, valid_until FROM instrument WHERE id IN (:ids)""")
			.param("ids", ids)
			.query((rs, n) -> new Registered(rs.getLong("id"), rs.getString("name"), rs.getString("serial_no"),
					rs.getString("make"), rs.getObject("valid_until", LocalDate.class)))
			.list().stream()
			.collect(Collectors.toMap(Registered::id, Function.identity()));
		List<ReportDetails.Instrument> instruments = d.instruments().stream().map(i -> {
			Registered r = i.instrumentId() == null ? null : found.get(i.instrumentId());
			return r == null ? new ReportDetails.Instrument(i.name(), null, null, null, null, null)
					: new ReportDetails.Instrument(r.name(), r.serialNo(), r.make(), i.calibratedOn(), r.validUntil(), r.id());
		}).toList();
		return new ReportDetails(d.requestNo(), d.requestDate(), d.customerName(), d.customerAddress(), d.customerGstin(),
				d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), d.make(), d.model(),
				d.equipmentId(), d.serialNo(), d.maxKvp(), d.maxMas(), d.testDate(), d.engineerName(),
				d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(), d.workingCondition(), d.remarks(),
				instruments);
	}
}
