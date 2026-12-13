package com.becq.qamanager.scheduler;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/scheduler")
public class SchedulerController {

	private final SchedulerService scheduler;
	private final RenewalPlanner renewals;

	public SchedulerController(SchedulerService scheduler, RenewalPlanner renewals) {
		this.scheduler = scheduler;
		this.renewals = renewals;
	}

	@GetMapping("/visits")
	public Map<String, Object> visits(@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate from,
			@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate to,
			@RequestParam(required = false) Long engineerId, @AuthenticationPrincipal SessionUser user) {
		return scheduler.calendar(from, to, engineerId, user);
	}

	@GetMapping("/history")
	public Map<String, Object> history(@RequestParam(required = false) String q,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.all(q, user);
	}

	@GetMapping("/visits/{id}")
	public Map<String, Object> visit(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return scheduler.get(id, user);
	}

	/** The requests still waiting for a visit, for the booking form. */
	@GetMapping("/options")
	public Map<String, Object> options(@RequestParam(required = false) Long requestId,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.options(requestId, user);
	}

	@PostMapping("/visits")
	public Map<String, Object> book(@RequestBody BookingForm form, @AuthenticationPrincipal SessionUser user) {
		return scheduler.book(form, user);
	}

	@PutMapping("/visits/{id}")
	public Map<String, Object> change(@PathVariable long id, @RequestBody VisitForm form,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.change(id, form, user);
	}

	/** The hospital called the visit off: {version, reason}. The request waits for a new visit. */
	@PostMapping("/visits/{id}/cancel")
	public Map<String, Object> cancel(@PathVariable long id, @RequestBody CancelForm form,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.cancel(id, form, user);
	}

	/**
	 * For other modules: {"visit": {...}, "visits": [...]}. "visit" is the first open visit, null when none is booked;
	 * "visits" every open visit, earliest first (a request split over several days).
	 */
	@GetMapping("/requests/{requestId}/visit")
	public Map<String, Object> visitOfRequest(@PathVariable long requestId, @AuthenticationPrincipal SessionUser user) {
		List<Map<String, Object>> visits = scheduler.visitsOf(requestId, user);
		Map<String, Object> result = new HashMap<>();
		result.put("visit", visits.isEmpty() ? null : visits.getFirst());
		result.put("visits", visits);
		return result;
	}

	/** The request's machines, for picking which ones a visit covers. */
	@GetMapping("/requests/{requestId}/machines")
	public List<Map<String, Object>> machinesOfRequest(@PathVariable long requestId,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.requestMachines(requestId, user);
	}

	/** For Staff Management's assign form. */
	@GetMapping("/engineers")
	public List<Map<String, Object>> engineers(@AuthenticationPrincipal SessionUser user) {
		return scheduler.engineers(user);
	}

	/** Staff Management assigns or changes the engineer of a booked visit. */
	@PutMapping("/visits/{id}/engineer")
	public Map<String, Object> assign(@PathVariable long id, @RequestBody EngineerForm form,
			@AuthenticationPrincipal SessionUser user) {
		return scheduler.assignEngineer(id, form, user);
	}

	@GetMapping("/renewals")
	public Map<String, Object> renewals(@RequestParam(defaultValue = "30") int days,
			@AuthenticationPrincipal SessionUser user) {
		return renewals.plan(days, user);
	}
}
