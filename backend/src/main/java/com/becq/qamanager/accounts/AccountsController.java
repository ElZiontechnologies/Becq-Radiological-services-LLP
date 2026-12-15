package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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

	/** Cancelling an invoice or a note: its version (invoices) and why. */
	public record CancelBody(Integer version, String reason) {
	}

	/** A quotation's new status, or a conversion, with its version. */
	public record StatusBody(String status, Integer version) {
	}

	private final SetupService setup;
	private final InvoiceService invoices;
	private final ReportService reports;
	private final QuotationService quotations;
	private final NoteService notes;
	private final ExpenseService expenses;
	private final ExportService export;

	public AccountsController(SetupService setup, InvoiceService invoices, ReportService reports,
			QuotationService quotations, NoteService notes, ExpenseService expenses, ExportService export) {
		this.setup = setup;
		this.invoices = invoices;
		this.reports = reports;
		this.quotations = quotations;
		this.notes = notes;
		this.expenses = expenses;
		this.export = export;
	}

	/* ---------- BECQ's details ---------- */

	@GetMapping("/profile")
	public Map<String, Object> profile(@AuthenticationPrincipal SessionUser user) {
		return setup.profile(user);
	}

	/** The signature or seal printed on invoices. Images never change once stored, so the browser may keep them. */
	@GetMapping("/images/{id}")
	public ResponseEntity<byte[]> stampImage(@PathVariable long id) {
		return setup.stampImage(id)
			.map(image -> ResponseEntity.ok()
				.contentType(MediaType.parseMediaType((String) image.get("contentType")))
				.cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
				.body((byte[]) image.get("data")))
			.orElseGet(() -> ResponseEntity.notFound().build());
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

	@GetMapping("/receipts")
	public List<Map<String, Object>> receipts(@AuthenticationPrincipal SessionUser user) {
		return invoices.receipts(user);
	}

	@GetMapping("/counts")
	public Map<String, Object> counts(@AuthenticationPrincipal SessionUser user) {
		return reports.counts(user);
	}

	@PostMapping("/invoices/{id}/receipts")
	public Map<String, Object> receive(@PathVariable long id, @RequestBody ReceiptForm form,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.receive(id, form, user);
	}

	@PostMapping("/receipts")
	public Map<String, Object> receiveSplit(@RequestBody SplitReceiptForm form, @AuthenticationPrincipal SessionUser user) {
		return invoices.receiveSplit(form, user);
	}

	@PostMapping("/receipts/{id}/reverse")
	public Map<String, Object> reverseReceipt(@PathVariable long id, @RequestBody CancelBody body,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.reverseReceipt(id, body.reason(), user);
	}

	public record AdvanceBody(BigDecimal amount) {
	}

	@PostMapping("/invoices/{id}/advance")
	public Map<String, Object> adjustAdvance(@PathVariable long id, @RequestBody AdvanceBody body,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.adjustAdvance(id, body.amount(), user);
	}

	@PostMapping("/advances/{id}/reverse")
	public Map<String, Object> reverseAdvance(@PathVariable long id, @RequestBody CancelBody body,
			@AuthenticationPrincipal SessionUser user) {
		return invoices.reverseAdvance(id, body.reason(), user);
	}

	/* ---------- Quotations ---------- */

	@GetMapping("/quotations")
	public Map<String, Object> quotations(@RequestParam(required = false) String status,
			@RequestParam(required = false) String q, @AuthenticationPrincipal SessionUser user) {
		return quotations.list(status, q, user);
	}

	@GetMapping("/quotations/{id}")
	public Map<String, Object> quotation(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return quotations.get(id, user);
	}

	@PostMapping("/quotations")
	public Map<String, Object> createQuotation(@RequestBody QuotationService.QuotationForm form,
			@AuthenticationPrincipal SessionUser user) {
		return quotations.create(form, user);
	}

	@PutMapping("/quotations/{id}")
	public Map<String, Object> updateQuotation(@PathVariable long id, @RequestBody QuotationService.QuotationForm form,
			@AuthenticationPrincipal SessionUser user) {
		return quotations.update(id, form, user);
	}

	@PostMapping("/quotations/{id}/status")
	public Map<String, Object> quotationStatus(@PathVariable long id, @RequestBody StatusBody body,
			@AuthenticationPrincipal SessionUser user) {
		return quotations.setStatus(id, body.status(), body.version(), user);
	}

	/** An accepted quotation becomes a draft invoice. */
	@PostMapping("/quotations/{id}/convert")
	public Map<String, Object> convert(@PathVariable long id, @RequestBody StatusBody body,
			@AuthenticationPrincipal SessionUser user) {
		return quotations.convert(id, body.version(), user);
	}

	/* ---------- Credit and debit notes ---------- */

	@GetMapping("/notes")
	public List<Map<String, Object>> notes(@RequestParam(required = false) String kind,
			@AuthenticationPrincipal SessionUser user) {
		return notes.list(kind, user);
	}

	@GetMapping("/notes/{id}")
	public Map<String, Object> note(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return notes.get(id, user);
	}

	@PostMapping("/invoices/{id}/notes")
	public Map<String, Object> addNote(@PathVariable long id, @RequestBody NoteService.NoteForm form,
			@AuthenticationPrincipal SessionUser user) {
		return notes.create(id, form, user);
	}

	@PostMapping("/notes/{id}/cancel")
	public Map<String, Object> cancelNote(@PathVariable long id, @RequestBody CancelBody body,
			@AuthenticationPrincipal SessionUser user) {
		return notes.cancel(id, body.reason(), user);
	}

	/* ---------- Expenses ---------- */

	@GetMapping("/expenses")
	public Map<String, Object> expenses(@RequestParam(required = false) String month,
			@RequestParam(required = false) String category, @AuthenticationPrincipal SessionUser user) {
		return expenses.list(month, category, user);
	}

	@PostMapping("/expenses")
	public Map<String, Object> addExpense(@RequestBody ExpenseService.ExpenseForm form,
			@AuthenticationPrincipal SessionUser user) {
		return expenses.save(null, form, user);
	}

	@PutMapping("/expenses/{id}")
	public Map<String, Object> changeExpense(@PathVariable long id, @RequestBody ExpenseService.ExpenseForm form,
			@AuthenticationPrincipal SessionUser user) {
		return expenses.save(id, form, user);
	}

	@DeleteMapping("/expenses/{id}")
	public Map<String, Object> deleteExpense(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		expenses.delete(id, user);
		return Map.of("id", id);
	}

	/* ---------- Excel for the auditor ---------- */

	@GetMapping("/export.xlsx")
	public ResponseEntity<byte[]> exportWorkbook(@RequestParam(required = false) String fy,
			@AuthenticationPrincipal SessionUser user) {
		ExportService.Workbook book = export.workbook(fy, user);
		return ResponseEntity.ok()
			.contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
			.header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(book.fileName()).build().toString())
			.body(book.bytes());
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
