package com.becq.qamanager.dashboard;

import java.time.LocalDate;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {

	private final DashboardService dashboard;

	public DashboardController(DashboardService dashboard) {
		this.dashboard = dashboard;
	}

	@GetMapping
	public Map<String, Object> current(@AuthenticationPrincipal SessionUser user) {
		return dashboard.current(user);
	}

	@GetMapping("/period")
	public Map<String, Object> period(@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate from,
			@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate to,
			@RequestParam(required = false) Long clientId, @RequestParam(required = false) String modality,
			@AuthenticationPrincipal SessionUser user) {
		validateRange(from, to);
		return dashboard.period(from, to, clientId, Checks.blankToNull(modality), user);
	}

	@GetMapping("/requests")
	public Map<String, Object> requests(@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate from,
			@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate to,
			@RequestParam String status, @RequestParam(required = false) Long clientId,
			@RequestParam(required = false) String modality, @RequestParam(defaultValue = "1") int page,
			@AuthenticationPrincipal SessionUser user) {
		validateRange(from, to);
		return dashboard.requestDetails(from, to, status, clientId, Checks.blankToNull(modality), page, user);
	}

	private void validateRange(LocalDate from, LocalDate to) {
		try {
			Checks.date(from, "from", "From");
			Checks.date(to, "to", "To");
		}
		catch (ApiException error) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
		}
		if (to.isBefore(from)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
		}
	}

	@GetMapping("/equipment")
	public Map<String, Object> equipment(@RequestParam String status, @RequestParam(defaultValue = "1") int page,
			@AuthenticationPrincipal SessionUser user) {
		return dashboard.equipmentDetails(status, page, user);
	}
}
