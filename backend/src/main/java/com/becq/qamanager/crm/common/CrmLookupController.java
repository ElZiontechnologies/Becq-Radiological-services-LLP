package com.becq.qamanager.crm.common;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Read-only lookups shared by the CRM pages and the Dashboard module. */
@RestController
@RequestMapping("/api")
public class CrmLookupController {

	private final CrmLookupService lookups;

	public CrmLookupController(CrmLookupService lookups) {
		this.lookups = lookups;
	}

	@GetMapping("/search")
	public Map<String, Object> search(@RequestParam(defaultValue = "") String q) {
		return lookups.search(q);
	}

	@GetMapping("/crm/summary")
	public Map<String, Object> summary() {
		return lookups.summary();
	}

	@GetMapping("/crm/settings")
	public Map<String, Object> settings() {
		return lookups.settings();
	}

	/** One PIN can have several post offices. Unknown PINs return an empty list. */
	@GetMapping("/pincodes/{pin}")
	public Map<String, Object> pinCode(@PathVariable String pin) {
		List<Map<String, Object>> offices = lookups.pinCode(pin);
		return Map.of("items", offices);
	}
}
