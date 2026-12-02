package com.becq.qamanager.crm.equipment;

import java.math.BigDecimal;
import java.time.LocalDate;

/** What the equipment form sends. Checked in {@link EquipmentService}. */
public record EquipmentForm(Long clientId, Long siteId, String modality, String make, String model, String serialNo,
		String aerbEquipmentId, String aerbStatus, String licenceRegNo, String tubeSerial, BigDecimal maxKvp,
		BigDecimal maxMa, BigDecimal maxMas, BigDecimal ratedContinuousMa, String room, LocalDate installationDate,
		LocalDate lastQaDate, Integer qaFrequencyMonths, String status) {
}
