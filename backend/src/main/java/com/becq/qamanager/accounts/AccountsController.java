package com.becq.qamanager.accounts;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/accounts")
public class AccountsController {

	/** Cancelling an invoice: its version and why. */
	public record CancelBody(Integer version, String reason) {
	}

	private final SetupService setup;
	private final InvoiceService invoices;
	private final ReportService reports;

	public AccountsController(SetupService setup, InvoiceService invoices, ReportService reports) {
		this.setup = setup;
		this.invoices = invoices;
		this.reports = reports;
	}

	/* ---------- BECQ's details ---------- */

	@GetMapping("/profile")
	public Map<String, Object> profile(@AuthenticationPrincipal SessionUser user) {
		return setup.profile(user);
	}

	@PutMapping("/profile")
	public Map<String, Object> saveProfile(@RequestBody ProfileForm form, @AuthenticationPrincipal SessionUser user) {
		return setup.saveProfile(form, user);
	}

	/* ---------- Invoices and receipts ---------- */

	@GetMapping("/invoices")
	public Map<String, Object> invoices(@RequestParam(required = false) String status,
			@RequestParam(required = false) Long clientId, @RequestParam(required = false) String q,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.list(status, clientId, q, user);
	}

	@GetMapping("/invoices/{id}")
	public Map<String, Object> invoice(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return invoices.get(id, user);
	}

	/** Completed requests of a client not billed yet. */
	@GetMapping("/billable")
	public List<Map<String, Object>> billable(@RequestParam long clientId, @AuthenticationPrincipal SessionUser user) {
		return invoices.billable(clientId, user);
	}

	/** Invoice lines for a completed request, without prices. Not saved. */
	@GetMapping("/from-request/{requestId}")
	public Map<String, Object> fromRequest(@PathVariable long requestId, @AuthenticationPrincipal SessionUser user) {
		return invoices.fromRequest(requestId, user);
	}

	@PostMapping("/invoices")
	public Map<String, Object> create(@RequestBody InvoiceForm form, @AuthenticationPrincipal SessionUser user) {
		return invoices.create(form, user);
	}

	@PutMapping("/invoices/{id}")
	public Map<String, Object> update(@PathVariable long id, @RequestBody InvoiceForm form,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.update(id, form, user);
	}

	@DeleteMapping("/invoices/{id}")
	public Map<String, Object> deleteDraft(@PathVariable long id, @RequestParam Integer version,
			@AuthenticationPrincipal SessionUser user) {
		invoices.deleteDraft(id, version, user);
		return Map.of("id", id);
	}

	@PostMapping("/invoices/{id}/cancel")
	public Map<String, Object> cancel(@PathVariable long id, @RequestBody CancelBody body,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.cancel(id, body.version(), body.reason(), user);
	}

	@PostMapping("/invoices/{id}/receipts")
	public Map<String, Object> receive(@PathVariable long id, @RequestBody ReceiptForm form,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.receive(id, form, user);
	}

	/* ---------- Reports ---------- */

	@GetMapping("/outstanding")
	public Map<String, Object> outstanding(@AuthenticationPrincipal SessionUser user) {
		return reports.outstanding(user);
	}

	@GetMapping("/gst-summary")
	public Map<String, Object> gstSummary(@RequestParam(required = false) String fy,
			@AuthenticationPrincipal SessionUser user) {
		return reports.gstSummary(fy, user);
	}
}
