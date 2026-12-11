package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.equipment.EquipmentService;
import com.becq.qamanager.crm.service.QaReportHook;
import com.becq.qamanager.reports.calculation.Modality;
import com.becq.qamanager.reports.calculation.Overall;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Puts an issued report in the ULR register. The machine is the registered one with the report's serial number and
 * type; its QA test still open on a service request (a machine is open on one request at most) is marked report
 * issued with the ULR, and the machine's due date follows the result. With no open test (a retest a year or two
 * later) a request is made for it, so every ULR of the machine is in the register; the earlier ones stay. A report
 * whose machine is not in the Equipment Register is not submitted or issued. Runs inside the authorise transaction: if the register refuses, nothing is
 * issued and no ULR is used.
 */
@Component
class RegisterLink {

	/** Report modality → equipment modality in the CRM. */
	private static final Map<Modality, String> EQUIPMENT_MODALITY = Map.of(
			Modality.FIXED, "FIXED_RADIOGRAPHY", Modality.MOBILE, "MOBILE_PORTABLE_RADIOGRAPHY",
			Modality.CARM, "C_ARM", Modality.CATH, "CATH_LAB", Modality.MAMMO, "MAMMOGRAPHY",
			Modality.IOPA, "IOPA", Modality.OPG, "OPG", Modality.CBCT, "CBCT", Modality.BMD, "BMD");

	private record Link(Long equipmentId, Long requestId) {
	}

	/** Where a report is in the register, and the test date it was issued with. */
	private record Issued(Link link, LocalDate testDate) {
	}

	private final JdbcClient jdbc;
	private final QaReportHook hook;
	private final EquipmentService equipment;

	RegisterLink(JdbcClient jdbc, QaReportHook hook, EquipmentService equipment) {
		this.jdbc = jdbc;
		this.hook = hook;
		this.equipment = equipment;
	}

	/** Refuses a report whose machine is not in the Equipment Register; an amendment keeps its report's machine. */
	void requireMachine(ReportRecord report) {
		if (report.isAmendment() && issued(report.amendOf()).link().equipmentId() != null) {
			return;
		}
		machine(report).orElseThrow(() -> notRegistered(report));
	}

	/** A first issue (version 1) under a new ULR. */
	void issued(ReportRecord report, String ulr, LocalDate issuedOn, Overall overall, SessionUser user) {
		long equipmentId = machine(report).orElseThrow(() -> notRegistered(report));
		LocalDate testDate = report.details().testDate();
		Optional<Long> open = openQaTest(equipmentId);
		long requestId = refusedAsConflict(() -> {
			if (open.isEmpty()) {
				return hook.recordQaReportWithNewRequest(equipmentId, ulr, issuedOn, testDate, overall.name(), user);
			}
			hook.recordQaReport(open.get(), equipmentId, ulr, issuedOn, testDate, overall.name(), user);
			return open.get();
		});
		save(report.id(), new Link(equipmentId, requestId));
	}

	/** An amendment issued under the ULR of the report it replaces, which keeps that report's place in the register. */
	void amended(ReportRecord amendment, long originalId, String ulr, Overall overall, SessionUser user) {
		Issued original = issued(originalId);
		Link link = original.link();
		if (link.equipmentId() == null) {
			// Issued before reports were linked to the register: only the machine's due date can follow.
			link = new Link(machine(amendment).orElseThrow(() -> notRegistered(amendment)), null);
		}
		long equipmentId = link.equipmentId();
		LocalDate replaced = original.testDate();
		LocalDate testDate = amendment.details().testDate();
		Long requestId = link.requestId();
		refusedAsConflict(() -> {
			if (requestId == null) {
				equipment.correctQaResult(equipmentId, replaced, testDate, overall.name(), user);
			}
			else {
				hook.recordAmendedQaReport(requestId, equipmentId, ulr, replaced, testDate, overall.name(), user);
			}
			return null;
		});
		save(amendment.id(), link);
	}

	private Issued issued(long reportId) {
		return jdbc.sql("""
				SELECT equipment_id, request_id, CAST(details ->> 'testDate' AS date) AS test_date
				FROM qa_report WHERE id = :id""")
			.param("id", reportId)
			.query((rs, n) -> new Issued(
					new Link(rs.getObject("equipment_id", Long.class), rs.getObject("request_id", Long.class)),
					rs.getObject("test_date", LocalDate.class)))
			.single();
	}

	private static ReportExceptions.NotReady notRegistered(ReportRecord report) {
		return new ReportExceptions.NotReady(List.of("No " + report.modality().displayName() + " machine with serial no. "
				+ report.details().serialNo().trim() + " is in the Equipment Register"));
	}

	/** The machine the test was started from, else the registered one with the report's serial no. and type. */
	private Optional<Long> machine(ReportRecord report) {
		if (report.equipmentId() != null) {
			return Optional.of(report.equipmentId());
		}
		String serial = report.details().serialNo();
		if (serial == null || serial.isBlank()) {
			return Optional.empty();
		}
		return jdbc.sql("SELECT id FROM equipment WHERE serial_norm = :serial AND modality = :modality")
			.param("serial", Checks.normSerial(serial))
			.param("modality", EQUIPMENT_MODALITY.get(report.modality()))
			.query(Long.class)
			.optional();
	}

	/** The open request with the machine's QA test still to report. */
	private Optional<Long> openQaTest(long equipmentId) {
		return jdbc.sql("""
				SELECT r.id
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id = :equipmentId AND i.service_type = 'QA_TEST'
				  AND i.item_status IN ('PENDING', 'IN_PROGRESS')
				  AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
				ORDER BY r.request_date, r.id
				LIMIT 1""")
			.param("equipmentId", equipmentId)
			.query(Long.class)
			.optional();
	}

	private void save(long reportId, Link link) {
		jdbc.sql("UPDATE qa_report SET equipment_id = :equipmentId, request_id = :requestId WHERE id = :id")
			.param("equipmentId", link.equipmentId(), java.sql.Types.BIGINT)
			.param("requestId", link.requestId(), java.sql.Types.BIGINT)
			.param("id", reportId)
			.update();
	}

	/** The register's refusal (a ULR already in it, a future test date…) is shown as the report's conflict. */
	private static <T> T refusedAsConflict(java.util.function.Supplier<T> call) {
		try {
			return call.get();
		}
		catch (ApiException ex) {
			throw new ReportExceptions.Conflict(ex.getMessage());
		}
	}
}
