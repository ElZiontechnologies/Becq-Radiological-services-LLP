package com.becq.qamanager.crm.service;

import java.time.LocalDate;
import java.util.OptionalInt;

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
		int months = frequencyMonths(requestId, equipmentId);
		requests.markItemReportIssued(requestId, equipmentId, ulrNo, reportDate, user);
		equipment.applyQaResult(equipmentId, testDate, overallResult, user, months);
		requests.recordItemQaResult(requestId, equipmentId, ulrNo, testDate, overallResult, months);
	}

	/**
	 * The months the next QA falls due after this machine's test on this request: the QA frequency chosen on the
	 * approved SRF, or Settings' when the request did not come from an SRF.
	 */
	public int frequencyMonths(long requestId, long equipmentId) {
		return requests.srfFrequencyMonths(requestId, equipmentId).orElse(equipment.qaFrequencyMonths());
	}

	/** The months the SRF chose for this machine on this request, if it has one (a report before it is issued asks). */
	public OptionalInt srfFrequencyMonths(long requestId, long equipmentId) {
		return requests.srfFrequencyMonths(requestId, equipmentId);
	}

	/**
	 * A report issued for a machine that no open request has for QA (a retest a year or two later, say): a request is
	 * made for it on the test date, and the report recorded on it as above. Earlier reports of the machine stay.
	 *
	 * @return the new request's id
	 */
	@Transactional
	public long recordQaReportWithNewRequest(long equipmentId, String ulrNo, LocalDate reportDate, LocalDate testDate,
			String overallResult, SessionUser user) {
		long requestId = requests.createForQaReport(equipmentId, testDate, user);
		recordQaReport(requestId, equipmentId, ulrNo, reportDate, testDate, overallResult, user);
		return requestId;
	}

	/**
	 * An amendment of a report already in the register, under the same ULR: the item keeps its status and report date,
	 * and takes the amended test date and result; the machine's due date follows them, also back to an earlier date
	 * when the replaced test date was wrong.
	 */
	@Transactional
	public void recordAmendedQaReport(long requestId, long equipmentId, String ulrNo, LocalDate replacedTestDate,
			LocalDate testDate, String overallResult, SessionUser user) {
		int months = frequencyMonths(requestId, equipmentId);
		requests.recordItemQaResult(requestId, equipmentId, ulrNo, testDate, overallResult, months);
		equipment.correctQaResult(equipmentId, replacedTestDate, testDate, overallResult, user, months);
	}
}
