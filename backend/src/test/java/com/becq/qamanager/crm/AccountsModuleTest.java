package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.accounts.InvoiceForm;
import com.becq.qamanager.accounts.InvoiceService;
import com.becq.qamanager.accounts.ProfileForm;
import com.becq.qamanager.accounts.ReceiptForm;
import com.becq.qamanager.accounts.ReportService;
import com.becq.qamanager.accounts.SetupService;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.OutstandingProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;

/** Accounts (PRD 12) against a real database: GST invoices, receipts, outstanding and the GST summary. */
class AccountsModuleTest extends CrmIntegrationTest {

	@Autowired
	SetupService setup;

	@Autowired
	InvoiceService invoices;

	@Autowired
	ReportService reports;

	@Autowired
	OutstandingProvider outstanding;

	long client;
	long machine;

	@BeforeEach
	void books() {
		jdbc.sql("TRUNCATE accounts_number").update();
		jdbc.sql("UPDATE accounts_profile SET gst_rate = 18, sac_code = '998346', invoice_prefix = 'INV', payment_days = 30")
			.update();
		client = invoiceClient("KG Hospital");
		machine = machine(client, "CF-1", "2024-11-01");
	}

	private static InvoiceForm.Line line(String description, String price) {
		return new InvoiceForm.Line(description, "998346", null, BigDecimal.ONE, new BigDecimal(price), BigDecimal.ZERO);
	}

	private static InvoiceForm.Line noSac(String description, String price) {
		return new InvoiceForm.Line(description, null, null, BigDecimal.ONE, new BigDecimal(price), BigDecimal.ZERO);
	}

	private static InvoiceForm form(long clientId, Long requestId, LocalDate date, boolean issue, Integer version,
			ReceiptForm payment, InvoiceForm.Line... lines) {
		return new InvoiceForm(clientId, requestId, date, null, null, null, null, List.of(lines), issue, version, payment, null,
				true, "33AABCK1234F1Z6");
	}

	private Map<String, Object> issue(long clientId, String price) {
		return invoices.create(form(clientId, null, TODAY, true, null, null, line("QA test", price)), accounts);
	}

	private long completedRequest() {
		long request = request(client, machine);
		requests.markItemReportIssued(request, machine, "ULR-" + request, TODAY, admin);
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");
		return request;
	}

	private static ReceiptForm paid(String amount, String tds, String mode, String reference) {
		return new ReceiptForm(null, new BigDecimal(amount), new BigDecimal(tds), mode, reference, null);
	}

	private Map<String, Object> invoice(long id) {
		return invoices.get(id, accounts);
	}

	/* ---------- Setup ---------- */

	@Test
	void companyDetailsAreChecked() {
		ProfileForm good = new ProfileForm("BECQ Radiological Service Provider LLP", "Coimbatore", null, null,
				"33AABCB1234F1Z5", "AABCB1234F", "State Bank of India", "1234567890", "SBIN0001234", "RS Puram", null);
		assertThat(setup.saveProfile(good, accounts)).containsEntry("gstin", "33AABCB1234F1Z5");
		assertThat(refused(() -> setup.saveProfile(new ProfileForm(null, null, null, null, "32AABCB1234F1Z5", null, null,
				null, null, null, null), accounts)).field()).isEqualTo("gstin");
		assertThat(refused(() -> setup.saveProfile(new ProfileForm(null, null, null, null, "33AABCB1234F1Z5", "AABCX1234F",
				null, null, null, null, null), accounts)).field())
			.isEqualTo("pan");
		assertThat(refused(() -> setup.saveProfile(new ProfileForm(null, null, null, null, null, null, null, null, "SBIN123",
				null, null), accounts)).field()).isEqualTo("bankIfsc");
		assertThat(refused(() -> setup.saveProfile(good, engineer)).status().value()).isEqualTo(403);
	}

	/* ---------- Invoices ---------- */

	@Test
	void aCompletedRequestIsBilledWithItsMachinesListed() {
		long request = completedRequest();
		assertThat(invoices.billable(client, accounts)).singleElement()
			.satisfies(r -> assertThat(r).containsEntry("id", request));

		Map<String, Object> draft = invoices.fromRequest(request, accounts);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> lines = (List<Map<String, Object>>) draft.get("lines");
		// One item per machine with a report, described for the invoice; the office enters the price.
		assertThat(lines).singleElement().satisfies(l -> assertThat(l).containsEntry("equipmentId", machine)
			.containsEntry("sacCode", null)
			.containsEntry("unitPrice", null)
			.satisfies(x -> assertThat((String) x.get("description")).isEqualTo("QA test of C-Arm – Siemens Cios, Sl. No. CF-1")));

		Map<String, Object> saved = invoices.create(form(client, request, TODAY, true, null, null,
				new InvoiceForm.Line((String) lines.getFirst().get("description"), "998346", machine, BigDecimal.ONE,
						new BigDecimal("6000"), BigDecimal.ZERO)), accounts);
		assertThat(saved).containsEntry("invoiceNo", "INV/26-27/0001");
		Map<String, Object> invoice = invoice((long) saved.get("id"));
		// Tamil Nadu client, Tamil Nadu company: CGST + SGST at 9% each.
		assertThat(invoice).containsEntry("intraState", true).containsEntry("paymentStatus", "UNPAID")
			.containsEntry("billName", "KG Hospital").containsEntry("requestId", request);
		assertThat((BigDecimal) invoice.get("cgst")).isEqualByComparingTo("540");
		assertThat((BigDecimal) invoice.get("sgst")).isEqualByComparingTo("540");
		assertThat((BigDecimal) invoice.get("total")).isEqualByComparingTo("7080");

		assertThat(invoices.billable(client, accounts)).isEmpty();
		assertThat(refused(() -> invoices.create(form(client, request, TODAY, true, null, null, line("Again", "100")),
				accounts)).getMessage()).contains("INV/26-27/0001");
	}

	@Test
	void anotherStateIsBilledWithIgst() {
		long kerala = (long) clients.create(clientForm("Palakkad Medical Centre", "Palakkad", "Kerala", null), admin)
			.get("id");
		long id = (long) invoices.create(withGstin(kerala, "32AABCP1234F1Z5", "12800"), accounts).get("id");
		Map<String, Object> invoice = invoice(id);
		assertThat(invoice).containsEntry("intraState", false).containsEntry("billState", "Kerala")
			.containsEntry("billStateCode", "32");
		assertThat((BigDecimal) invoice.get("igst")).isEqualByComparingTo("2304");
		assertThat((BigDecimal) invoice.get("cgst")).isEqualByComparingTo("0");
		assertThat((BigDecimal) invoice.get("total")).isEqualByComparingTo("15104");
	}

	@Test
	void theGstinStateDecidesGstOrIgst() {
		// The GSTIN typed on the invoice decides, not a switch: 33 (Tamil Nadu, BECQ's state) → CGST + SGST, 29 → IGST.
		Map<String, Object> same = invoice((long) invoices.create(withGstin(client, "33AABCK1234F1Z6", "1000"), accounts).get("id"));
		assertThat(same).containsEntry("intraState", true);
		assertThat((BigDecimal) same.get("cgst")).isEqualByComparingTo("90");
		assertThat((BigDecimal) same.get("igst")).isEqualByComparingTo("0");

		Map<String, Object> other = invoice((long) invoices.create(withGstin(client, "29AABCK1234F1Z6", "1000"), accounts).get("id"));
		assertThat(other).containsEntry("intraState", false).containsEntry("billState", "Karnataka")
			.containsEntry("billStateCode", "29");
		assertThat((BigDecimal) other.get("igst")).isEqualByComparingTo("180");
		assertThat((BigDecimal) other.get("cgst")).isEqualByComparingTo("0");

		// 99 is not a state code.
		assertThat(refused(() -> invoices.create(withGstin(client, "99AABCK1234F1Z6", "1000"), accounts)).field())
			.isEqualTo("clientGstin");
	}

	private static InvoiceForm withGstin(long clientId, String gstin, String price) {
		return new InvoiceForm(clientId, null, TODAY, null, null, null, null, List.of(line("QA test", price)), true, null, null,
				null, true, gstin);
	}

	@Test
	void requestsMustBeCompletedAndBelongToTheClient() {
		long open = request(client, machine(client, "CF-2", null));
		assertThat(refused(() -> invoices.create(form(client, open, TODAY, false, null, null, line("QA", "1")), accounts))
			.getMessage()).contains("completed");
		long done = completedRequest();
		long other = invoiceClient("Erode Scans");
		assertThat(refused(() -> invoices.create(form(other, done, TODAY, false, null, null, line("QA", "1")), accounts))
			.getMessage()).contains("another client");
	}

	@Test
	void draftsHaveNoNumberAndNumbersHaveNoGaps() {
		Map<String, Object> draft = invoices.create(form(client, null, TODAY, false, null, null, line("QA", "1000")),
				accounts);
		long draftId = (long) draft.get("id");
		assertThat(draft).containsEntry("invoiceNo", null);
		assertThat(invoice(draftId)).containsEntry("status", "DRAFT").containsEntry("canEdit", true);

		// A refused issue takes no number.
		assertThat(refused(() -> issue(client, "0")).field()).isEqualTo("lines");
		assertThat(issue(client, "500")).containsEntry("invoiceNo", "INV/26-27/0001");

		invoices.update(draftId, form(client, null, TODAY, true, 1, null, line("QA", "1200")), accounts);
		assertThat(invoice(draftId)).containsEntry("invoiceNo", "INV/26-27/0002").containsEntry("status", "ISSUED");
		// Issued invoices are never edited or deleted.
		assertThat(refused(() -> invoices.update(draftId, form(client, null, TODAY, true, 2, null, line("QA", "1")),
				accounts)).getMessage()).contains("can't be changed");
		assertThat(refused(() -> invoices.deleteDraft(draftId, 2, accounts)).status().value()).isEqualTo(409);

		long another = (long) invoices.create(form(client, null, TODAY, false, null, null, line("QA", "1")), accounts)
			.get("id");
		invoices.deleteDraft(another, 1, accounts);
		assertThat(refused(() -> invoice(another)).status().value()).isEqualTo(404);

		// Numbers carry on from the stored counter of the financial year.
		jdbc.sql("UPDATE accounts_number SET next_number = 40").update();
		assertThat(issue(client, "100")).containsEntry("invoiceNo", "INV/26-27/0040");
	}

	@Test
	void datesAndLinesAreChecked() {
		assertThat(refused(() -> invoices.create(form(client, null, TODAY.plusDays(1), true, null, null, line("QA", "1")),
				accounts)).field()).isEqualTo("invoiceDate");
		assertThat(refused(() -> invoices.create(new InvoiceForm(client, null, TODAY, TODAY.minusDays(1), null, null, null,
				List.of(line("QA", "1")), true, null, null), accounts)).field()).isEqualTo("dueDate");
		assertThat(refused(() -> invoices.create(form(client, null, TODAY, true, null, null), accounts)).field())
			.isEqualTo("lines");
		assertThat(refused(() -> invoices.create(form(client, null, TODAY, true, null, null,
				new InvoiceForm.Line("QA", "998346", null, BigDecimal.ONE, new BigDecimal("1"), new BigDecimal("101"))), accounts))
			.getMessage()).contains("discount");
		long other = invoiceClient("Erode Scans");
		assertThat(refused(() -> invoices.create(form(other, null, TODAY, true, null, null,
				new InvoiceForm.Line("QA", "998346", machine, BigDecimal.ONE, BigDecimal.TEN, BigDecimal.ZERO)), accounts))
			.getMessage()).contains("another client");
		// The due date follows the payment days when left empty.
		long id = (long) issue(client, "100").get("id");
		assertThat(invoice(id)).containsEntry("dueDate", TODAY.plusDays(30).toString());
	}

	@Test
	void withGstIsNumberedInvAndWithoutGstInvaEachFromOne() {
		InvoiceForm with = new InvoiceForm(client, null, TODAY, null, null, null, null, List.of(line("QA test", "100")),
				true, null, null, null, true, null);
		assertThat((String) invoices.create(with, accounts).get("invoiceNo")).startsWith("INV/");

		InvoiceForm without = new InvoiceForm(client, null, TODAY, null, null, null, null, List.of(noSac("QA test", "100")),
				true, null, null, null, false, null);
		Map<String, Object> made = invoices.create(without, accounts);
		assertThat((String) made.get("invoiceNo")).startsWith("INVA/").endsWith("/0001");
		Map<String, Object> bill = invoices.get((long) made.get("id"), accounts);
		assertThat((BigDecimal) bill.get("total")).isEqualByComparingTo("100");
		assertThat((BigDecimal) bill.get("cgst")).isZero();
		assertThat(bill).containsEntry("withGst", false);
	}

	@Test
	void anInvoiceWithGstNeedsTheClientGstinAndASacCode() {
		long noGstin = client("No GSTIN Clinic");
		InvoiceForm untyped = new InvoiceForm(noGstin, null, TODAY, null, null, null, null, List.of(line("QA", "1")), true,
				null, null, null, true, null);
		assertThat(refused(() -> invoices.create(untyped, accounts)).field()).isEqualTo("clientGstin");
		InvoiceForm typed = new InvoiceForm(noGstin, null, TODAY, null, null, null, null, List.of(line("QA", "1")), true,
				null, null, null, true, "33AABCB1234F1Z5");
		long typedId = (long) invoices.create(typed, accounts).get("id");
		assertThat(invoices.get(typedId, accounts)).containsEntry("billGstin", "33AABCB1234F1Z5");
		InvoiceForm badGstin = new InvoiceForm(noGstin, null, TODAY, null, null, null, null, List.of(line("QA", "1")), true,
				null, null, null, true, "123");
		assertThat(refused(() -> invoices.create(badGstin, accounts)).field()).isEqualTo("clientGstin");
		assertThat(refused(() -> invoices.create(form(client, null, TODAY, true, null, null, noSac("QA", "1")), accounts))
			.getMessage()).contains("SAC");
	}

	/* ---------- Receipts ---------- */

	@Test
	void receiptsWithTdsSettleTheBalanceAndNeverMore() {
		long id = (long) issue(client, "15500").get("id"); // 15500 + 18% = 18290
		invoices.receive(id, paid("15000", "300", "UPI", "UTR123"), accounts);
		Map<String, Object> part = invoice(id);
		assertThat(part).containsEntry("paymentStatus", "PART_PAID");
		assertThat((BigDecimal) part.get("balance")).isEqualByComparingTo("2990");

		assertThat(refused(() -> invoices.receive(id, paid("3000", "0", "UPI", "UTR124"), accounts)).getMessage())
			.contains("more than the balance");
		assertThat(refused(() -> invoices.receive(id, paid("10", "0", "UPI", null), accounts)).field())
			.isEqualTo("reference");
		assertThat(refused(() -> invoices.receive(id, paid("10", "0", "CARD", "X"), accounts)).field()).isEqualTo("mode");
		assertThat(refused(() -> invoices.receive(id, new ReceiptForm(TODAY.plusDays(1), BigDecimal.TEN, BigDecimal.ZERO,
				"CASH", null, null), accounts)).field()).isEqualTo("receiptDate");

		invoices.receive(id, paid("2990", "0", "CASH", null), accounts);
		Map<String, Object> done = invoice(id);
		assertThat(done).containsEntry("paymentStatus", "PAID").containsEntry("canReceive", false);
		assertThat((List<?>) done.get("receipts")).hasSize(2);
	}

	@Test
	void paymentCanBeRecordedWhileIssuing() {
		Map<String, Object> saved = invoices.create(form(client, null, TODAY, true, null, paid("7080", "0", "CASH", null),
				line("QA", "6000")), accounts);
		assertThat(invoice((long) saved.get("id"))).containsEntry("paymentStatus", "PAID");
		assertThat(refused(() -> invoices.create(form(client, null, TODAY, false, null, paid("1", "0", "CASH", null),
				line("QA", "6000")), accounts)).field()).isEqualTo("payment");
		// Too much on the form: nothing is saved, not even the invoice.
		long before = count("invoice");
		assertThat(refused(() -> invoices.create(form(client, null, TODAY, true, null, paid("9000", "0", "CASH", null),
				line("QA", "6000")), accounts)).field()).isEqualTo("payment");
		assertThat(count("invoice")).isEqualTo(before);
	}

	/* ---------- Cancelling ---------- */

	@Test
	void cancellingKeepsTheNumberAndFreesTheRequest() {
		long request = completedRequest();
		long id = (long) invoices.create(form(client, request, TODAY, true, null, null, line("QA", "6000")), accounts)
			.get("id");
		assertThat(refused(() -> invoices.cancel(id, 1, "short", accounts)).field()).isEqualTo("reason");
		invoices.cancel(id, 1, "Wrong GSTIN on the invoice", accounts);
		assertThat(invoice(id)).containsEntry("status", "CANCELLED").containsEntry("invoiceNo", "INV/26-27/0001")
			.containsEntry("canCancel", false);
		assertThat(invoices.billable(client, accounts)).hasSize(1);
		assertThat(outstanding.outstanding(client)).get().satisfies(v -> assertThat(v).isEqualByComparingTo("0"));
		assertThat(refused(() -> invoices.receive(id, paid("1", "0", "CASH", null), accounts)).status().value())
			.isEqualTo(409);
		// The next invoice takes the next number; 0001 is never reused.
		assertThat(invoices.create(form(client, request, TODAY, true, null, null, line("QA", "6000")), accounts))
			.containsEntry("invoiceNo", "INV/26-27/0002");
	}

	/* ---------- Reports ---------- */

	@Test
	void outstandingIsAgedByInvoiceDate() {
		long recent = (long) issue(client, "1000").get("id"); // 1180
		long old = (long) invoices.create(form(client, null, TODAY.minusDays(45), true, null, null, line("QA", "2000")),
				accounts).get("id"); // 2360, 45 days old, overdue
		invoices.receive(recent, paid("180", "0", "CASH", null), accounts);
		long paidOff = (long) issue(invoiceClient("Erode Scans"), "100").get("id");
		invoices.receive(paidOff, paid("118", "0", "CASH", null), accounts);

		Map<String, Object> report = reports.outstanding(accounts);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> rows = (List<Map<String, Object>>) report.get("clients");
		assertThat(rows).singleElement().satisfies(row -> {
			assertThat((BigDecimal) row.get("balance")).isEqualByComparingTo("3360");
			assertThat((BigDecimal) row.get("days0to30")).isEqualByComparingTo("1000");
			assertThat((BigDecimal) row.get("days31to60")).isEqualByComparingTo("2360");
			assertThat((BigDecimal) row.get("overdue")).isEqualByComparingTo("2360");
		});
		assertThat(invoice(old)).containsEntry("paymentStatus", "OVERDUE");
		assertThat(outstanding.outstanding(client)).get().satisfies(v -> assertThat(v).isEqualByComparingTo("3360"));
	}

	@Test
	void theGstSummaryAddsUpIssuedInvoicesByMonth() {
		issue(client, "1000");
		long kerala = (long) clients.create(clientForm("Palakkad Medical Centre", "Palakkad", "Kerala", null), admin)
			.get("id");
		invoices.create(withGstin(kerala, "32AABCP1234F1Z5", "2000"), accounts);
		invoices.create(form(client, null, TODAY, false, null, null, line("Draft", "5000")), accounts);
		long cancelled = (long) issue(client, "9000").get("id");
		invoices.cancel(cancelled, 1, "Raised by mistake", accounts);

		Map<String, Object> summary = reports.gstSummary("26-27", accounts);
		@SuppressWarnings("unchecked")
		Map<String, Object> totals = (Map<String, Object>) summary.get("totals");
		assertThat((BigDecimal) totals.get("taxable")).isEqualByComparingTo("3000");
		assertThat((BigDecimal) totals.get("cgst")).isEqualByComparingTo("90");
		assertThat((BigDecimal) totals.get("sgst")).isEqualByComparingTo("90");
		assertThat((BigDecimal) totals.get("igst")).isEqualByComparingTo("360");
		assertThat(totals).containsEntry("invoices", 2L);
		assertThat((List<?>) summary.get("months")).hasSize(1);
		assertThat(refused(() -> reports.gstSummary("26-28", accounts)).field()).isEqualTo("fy");
	}

	/* ---------- Who may do what ---------- */

	@Test
	void onlyAccountsAndAdminSeeMoney() {
		long id = (long) issue(client, "100").get("id");
		for (SessionUser user : List.of(engineer, viewer)) {
			assertThat(refused(() -> invoices.list(null, null, null, user)).status().value()).isEqualTo(403);
			assertThat(refused(() -> invoices.get(id, user)).status().value()).isEqualTo(403);
			assertThat(refused(() -> reports.outstanding(user)).status().value()).isEqualTo(403);
			assertThat(refused(() -> invoices.create(form(client, null, TODAY, true, null, null, line("QA", "1")), user))
				.status().value()).isEqualTo(403);
		}
		assertThat(invoices.list(null, null, null, admin)).containsEntry("canManage", true);
	}
}
