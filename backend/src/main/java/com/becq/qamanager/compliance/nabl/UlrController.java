package com.becq.qamanager.compliance.nabl;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;
import com.becq.qamanager.compliance.common.ComplianceException;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The ULR register. Numbers can't be typed: they are only issued by the system. */
@RestController
@RequestMapping("/api/compliance/nabl/ulr")
public class UlrController {

	private final UlrService service;

	public UlrController(UlrService service) {
		this.service = service;
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) Integer year,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		List<UlrService.Ulr> rows = service.list(year);
		return Map.of("prefix", service.prefix(), "items", rows);
	}

	/** Until QA &amp; Reports exists, an Admin can issue a ULR here. Body: {"location": "0" or "1"}. */
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public UlrService.Ulr issue(@RequestBody Map<String, String> body, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		String loc = body.get("location");
		if (loc == null || loc.length() != 1) {
			throw ComplianceException.invalid("location", "Choose lab (0) or site (1)");
		}
		return service.issue(loc.charAt(0), null, user);
	}

	@PostMapping("/{id}/cancel")
	public UlrService.Ulr cancel(@PathVariable long id, @RequestBody Map<String, String> body,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.cancel(id, body.get("reason"), user);
	}
}
