package com.becq.qamanager.crm.service;

import java.time.LocalDate;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.equipment.EquipmentService;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * For the QA &amp; Reports module: one call when a report is issued. It marks the machine's item REPORT_ISSUED and moves the
 * machine's due date together, so neither is saved without the other. The item keeps the test date, the result and
 * the recalibration date this test set, for the ULR register. Like the other hooks it does not check roles.
 */
@Service
public class QaReportHook {

	private final ServiceRequestService requests;
	private final EquipmentService equipment;

	public QaReportHook(ServiceRequestService requests, EquipmentService equipment) {
		this.requests = requests;
		this.equipment = equipment;
	}

	@Transactional
	public void recordQaReport(long requestId, long equipmentId, String ulrNo, LocalDate reportDate, LocalDate testDate,
			String overallResult, SessionUser user) {
		requests.markItemReportIssued(requestId, equipmentId, ulrNo, reportDate, user);
		equipment.applyQaResult(equipmentId, testDate, overallResult, user);
		requests.recordItemQaResult(requestId, equipmentId, ulrNo, testDate, overallResult);
	}
}
