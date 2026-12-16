package com.becq.qamanager.crm.service;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ReasonBody;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/requests")
public class ServiceRequestController {

	record Bulk(List<Long> equipmentIds, String notes) {
	}

	record Note(String body) {
	}

	record Import(List<Map<String, String>> rows, Boolean dryRun) {
	}

	private final ServiceRequestService requests;
	private final ServiceImportService imports;

	public ServiceRequestController(ServiceRequestService requests, ServiceImportService imports) {
		this.requests = requests;
		this.imports = imports;
	}

	/** The ULR register from Excel. Checks only (nothing saved) unless dryRun is false. */
	@PostMapping("/import")
	public Map<String, Object> importRows(@RequestBody Import body, @AuthenticationPrincipal SessionUser user) {
		return imports.importRows(body.rows(), !Boolean.FALSE.equals(body.dryRun()), user);
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) String status,
			@RequestParam(required = false) Long clientId,
			@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate from,
			@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate to,
			@RequestParam(required = false) String q, @RequestParam(required = false) Integer page,
			@RequestParam(defaultValue = "false") boolean board) {
		return requests.list(status, clientId, from, to, q, page, board);
	}

	/** The Dashboard's three tabs of open requests in one call, each as {@link #list} would answer it. */
	@GetMapping("/queue")
	public Map<String, Object> queue() {
		return Map.of("NEW", requests.list("NEW", null, null, null, null, null, false),
				"SCHEDULED", requests.list("SCHEDULED", null, null, null, null, null, false),
				"IN_PROGRESS", requests.list("IN_PROGRESS", null, null, null, null, null, false));
	}

	/** The ULR register: one row per machine on a request. */
	@GetMapping("/items")
	public Map<String, Object> items(@RequestParam(required = false) String status,
			@RequestParam(required = false) Long clientId,
			@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate from,
			@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate to,
			@RequestParam(required = false) String q, @RequestParam(required = false) Integer page) {
		return requests.listItems(status, clientId, from, to, q, page);
	}

	@GetMapping("/{id}")
	public Map<String, Object> get(@PathVariable long id) {
		return requests.get(id);
	}

	/** Pending work is made only when a signed SRF is approved (PRD M04), so a request can't be raised here. */
	@PostMapping
	public Map<String, Object> create(@RequestBody(required = false) ServiceRequestForm form,
			@AuthenticationPrincipal SessionUser user) {
		throw ServiceRequestService.onlyFromApprovedSrf();
	}

	@PostMapping("/bulk")
	public Map<String, Object> bulk(@RequestBody(required = false) Bulk body, @AuthenticationPrincipal SessionUser user) {
		throw ServiceRequestService.onlyFromApprovedSrf();
	}

	@PostMapping("/{id}/cancel")
	public Map<String, Object> cancel(@PathVariable long id, @RequestBody ReasonBody body,
			@AuthenticationPrincipal SessionUser user) {
		requests.cancel(id, body.reason(), user);
		return Map.of("id", id);
	}

	@PostMapping("/{id}/items/{itemId}/not-tested")
	public Map<String, Object> notTested(@PathVariable long id, @PathVariable long itemId, @RequestBody ReasonBody body,
			@AuthenticationPrincipal SessionUser user) {
		requests.markNotTested(id, itemId, body.reason(), user);
		return Map.of("id", id);
	}

	@GetMapping("/{id}/notes")
	public Map<String, Object> notes(@PathVariable long id) {
		return Map.of("items", requests.notes(id));
	}

	@PostMapping("/{id}/notes")
	public Map<String, Object> addNote(@PathVariable long id, @RequestBody Note body,
			@AuthenticationPrincipal SessionUser user) {
		return Map.of("id", requests.addNote(id, body.body(), user));
	}

	@GetMapping("/{id}/activity")
	public Map<String, Object> activity(@PathVariable long id) {
		return Map.of("items", requests.activity(id));
	}
}
