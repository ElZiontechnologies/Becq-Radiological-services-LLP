package com.becq.qamanager.srf;

import java.time.LocalDate;
import java.util.List;

/** The SRF as filled in. srfNo is optional and only an administrator may choose it; version is for editing. */
public record SrfForm(String srfNo, LocalDate srfDate, String requesterName, String requesterAddress, String siteName,
		String siteAddress, String emails, String conformityText, String decisionRule, List<Equipment> equipment,
		List<Capability> capability, Integer version, Long clientId) {

	public record Equipment(String type, String make, String model, String serialNo, String qaFrequency,
			String remarks) {
	}

	public record Capability(String item, Boolean yes, String remark) {
	}
}
