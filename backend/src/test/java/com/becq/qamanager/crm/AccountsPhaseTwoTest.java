package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import com.becq.qamanager.accounts.ExpenseService;
import com.becq.qamanager.accounts.ExportService;
import com.becq.qamanager.accounts.InvoiceForm;
import com.becq.qamanager.accounts.InvoiceService;
import com.becq.qamanager.accounts.NoteService;
import com.becq.qamanager.accounts.QuotationService;
import com.becq.qamanager.accounts.ReceiptForm;
import com.becq.qamanager.accounts.ReportService;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.OutstandingProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;

/** Accounts, second part: quotations (AC-02), credit and debit notes (AC-08), expenses (AC-09), Excel export (AC-11). */
class AccountsPhaseTwoTest extends CrmIntegrationTest {

	@Autowired
	QuotationService quotations;

	@Autowired
	InvoiceService invoices;

	@Autowired
	NoteService notes;

	@Autowired
	ExpenseService expenses;

	@Autowired
	ExportService export;

	@Autowired
	ReportService reports;

	@Autowired
	OutstandingProvider outstanding;

	long client;

	@BeforeEach
	void books() {
		jdbc.sql("TRUNCATE accounts_number").update();
		jdbc.sql("UPDATE accounts_profile SET gst_rate = 18, sac_code = '998346', invoice_prefix = 'INV', payment_days = 30")
			.update();
		client = invoiceClient("KG Hospital");
	}

	private static List<InvoiceForm.Line> items(String price) {
		return List.of(new InvoiceForm.Line("QA test of C-Arm", "998346", null, BigDecimal.ONE, new BigDecimal(price),
				BigDecimal.ZERO));
	}

	private QuotationService.QuotationForm quote(long clientId, String price, Integer version) {
		return new QuotationService.QuotationForm(clientId, TODAY, null, null, null, null, items(price), version);
	}

	private long issue(String price) {
		return (long) invoices.create(new InvoiceForm(client, null, TODAY, null, null, null, null, items(price), true, null,
				null), accounts).get("id");
	}

	private BigDecimal balance(long invoiceId) {
		return (BigDecimal) invoices.get(invoiceId, accounts).get("balance");
	}

	private static NoteService.NoteForm note(String kind, String taxable) {
		return new NoteService.NoteForm(kind, null, "Price agreed again with the hospital", new BigDecimal(taxable));
	}

	/* ---------- Quotations ---------- */

	@Test
	void aQuotationGoesFromDraftToAcceptedAndBecomesADraftInvoice() {
		Map<String, Object> made = quotations.create(quote(client, "6000", null), accounts);
		long id = (long) made.get("id");
		assertThat(made).containsEntry("quoteNo", "QT/26-27/0001");
		Map<String, Object> q = quotations.get(id, accounts);
		assertThat((BigDecimal) q.get("total")).isEqualByComparingTo("7080");
		assertThat(q).containsEntry("validUntil", TODAY.plusDays(30).toString()).containsEntry("canEdit", true)
			.containsEntry("canConvert", false);

		quotations.update(id, quote(client, "5000", 1), accounts);
		quotations.setStatus(id, "SENT", 2, accounts);
		quotations.update(id, quote(client, "5500", 3), accounts);
		assertThat((BigDecimal) quotations.get(id, accounts).get("total")).isEqualByComparingTo("6490");
		assertThat(refused(() -> quotations.convert(id, 4, accounts)).getMessage()).contains("accepted");
		quotations.setStatus(id, "ACCEPTED", 4, accounts);
		assertThat(refused(() -> quotations.update(id, quote(client, "1", 5), accounts)).status().value()).isEqualTo(409);
		assertThat(refused(() -> quotations.setStatus(id, "SENT", 5, accounts)).field()).isEqualTo("status");

		long invoiceId = (long) quotations.convert(id, 5, accounts).get("invoiceId");
		Map<String, Object> draft = invoices.get(invoiceId, accounts);
		assertThat(draft).containsEntry("status", "DRAFT").containsEntry("clientId", client)
			.containsEntry("reference", "QT/26-27/0001");
		assertThat((BigDecimal) draft.get("total")).isEqualByComparingTo("6490");
		assertThat((List<?>) draft.get("lines")).hasSize(1);
		assertThat(quotations.get(id, accounts)).containsEntry("canConvert", false).containsEntry("invoiceId", invoiceId);
		assertThat(refused(() -> quotations.convert(id, 6, accounts)).status().value()).isEqualTo(409);

		// The office issues the converted draft on the invoice form.
		invoices.update(invoiceId, new InvoiceForm(client, null, TODAY, null, "QT/26-27/0001", null, null, items("5500"),
				true, 1, null), accounts);
		assertThat(invoices.get(invoiceId, accounts)).containsEntry("invoiceNo", "INV/26-27/0001");
	}

	@Test
	void quotationsFollowGstAndValidityRules() {
		long kerala = (long) clients.create(clientForm("Palakkad Medical Centre", "Palakkad", "Kerala", null), admin)
			.get("id");
		long id = (long) quotations.create(quote(kerala, "12800", null), accounts).get("id");
		assertThat((BigDecimal) quotations.get(id, accounts).get("igst")).isEqualByComparingTo("2304");

		long old = (long) quotations.create(new QuotationService.QuotationForm(client, TODAY.minusDays(40),
				TODAY.minusDays(10), null, null, null, items("100"), null), accounts).get("id");
		assertThat(quotations.get(old, accounts)).containsEntry("expired", true);
		assertThat(refused(() -> quotations.create(new QuotationService.QuotationForm(client, TODAY, TODAY.minusDays(1),
				null, null, null, items("1"), null), accounts)).field()).isEqualTo("validUntil");

		quotations.setStatus(old, "REJECTED", 1, accounts);
		assertThat(refused(() -> quotations.convert(old, 2, accounts)).status().value()).isEqualTo(409);
		assertThat(refused(() -> quotations.create(quote(client, "1", null), engineer)).status().value()).isEqualTo(403);
		assertThat((List<?>) quotations.list("REJECTED", null, accounts).get("items")).hasSize(1);
	}

	/* ---------- Credit and debit notes ---------- */

	@Test
	void notesChangeTheBalanceAndTheGstSummary() {
		long id = issue("6000"); // 7080
		Map<String, Object> credit = notes.create(id, note("CREDIT", "1000"), accounts); // 1180
		assertThat(credit).containsEntry("noteNo", "CN/26-27/0001");
		assertThat(balance(id)).isEqualByComparingTo("5900");
		assertThat(outstanding.outstanding(client)).get().satisfies(v -> assertThat(v).isEqualByComparingTo("5900"));

		assertThat(refused(() -> notes.create(id, note("CREDIT", "5001"), accounts)).field()).isEqualTo("taxable");
		Map<String, Object> debit = notes.create(id, note("DEBIT", "500"), accounts); // 590
		assertThat(debit).containsEntry("noteNo", "DN/26-27/0001");
		assertThat(balance(id)).isEqualByComparingTo("6490");
		assertThat((List<?>) invoices.get(id, accounts).get("adjustments")).hasSize(2);

		Map<String, Object> summary = reports.gstSummary("26-27", accounts);
		@SuppressWarnings("unchecked")
		Map<String, Object> totals = (Map<String, Object>) summary.get("totals");
		assertThat((BigDecimal) totals.get("taxable")).isEqualByComparingTo("5500");
		assertThat((BigDecimal) totals.get("cgst")).isEqualByComparingTo("495");
		assertThat(totals).containsEntry("creditNotes", 1L).containsEntry("debitNotes", 1L);
		// The pills under the table: 7080 billed, less the 1180 credit note, plus the 590 debit note; nothing received yet.
		@SuppressWarnings("unchecked")
		Map<String, Object> money = (Map<String, Object>) summary.get("money");
		assertThat((BigDecimal) money.get("total")).isEqualByComparingTo("6490");
		assertThat((BigDecimal) money.get("paid")).isEqualByComparingTo("0");
		assertThat((BigDecimal) money.get("pending")).isEqualByComparingTo("6490");

		invoices.receive(id, new ReceiptForm(null, new BigDecimal("6490"), BigDecimal.ZERO, "CASH", null, null), accounts);
		assertThat(invoices.get(id, accounts)).containsEntry("paymentStatus", "PAID");
		// Money for the debit note is in, so it stays; the credit note can still be withdrawn.
		long debitId = (long) debit.get("id");
		assertThat(refused(() -> notes.cancel(debitId, "Entered by mistake", accounts)).getMessage()).contains("received");
		assertThat(refused(() -> invoices.cancel(id, (Integer) invoices.get(id, accounts).get("version"),
				"Wrong client billed", accounts)).getMessage()).contains("notes");
		notes.cancel((long) credit.get("id"), "Discount was not approved", accounts);
		assertThat(balance(id)).isEqualByComparingTo("1180");
		assertThat(notes.get((long) credit.get("id"), accounts)).containsEntry("status", "CANCELLED")
			.containsEntry("canCancel", false);
		assertThat(refused(() -> notes.cancel((long) credit.get("id"), "Twice over again", accounts)).status().value())
			.isEqualTo(409);
	}

	@Test
	@SuppressWarnings("unchecked")
	void aCreditNoteOnAPaidInvoiceBecomesAnAdvanceForTheNextInvoice() {
		long paid = issue("10000"); // 11800
		long receipt = ((Number) invoices.receive(paid, new ReceiptForm(null, new BigDecimal("11800"), BigDecimal.ZERO, "UPI",
				"UTR42", null), accounts).get("id")).longValue();
		// A credit note can't be more than the invoice is worth, paid or not.
		assertThat(refused(() -> notes.create(paid, note("CREDIT", "10001"), accounts)).getMessage()).contains("invoice's ₹11800");
		long credit = (long) notes.create(paid, note("CREDIT", "1000"), accounts).get("id"); // 1180, after payment
		Map<String, Object> inCredit = invoices.get(paid, accounts);
		assertThat(inCredit).containsEntry("paymentStatus", "PAID").containsEntry("canReceive", false);
		assertThat((BigDecimal) inCredit.get("advance")).isEqualByComparingTo("1180");
		assertThat(outstanding.outstanding(client)).get().satisfies(v -> assertThat(v).isEqualByComparingTo("0"));

		long next = issue("5000"); // 5900
		Map<String, Object> owing = invoices.get(next, accounts);
		assertThat(owing).containsEntry("canAdjustAdvance", true);
		assertThat((BigDecimal) owing.get("advanceAvailable")).isEqualByComparingTo("1180");
		assertThat(refused(() -> invoices.adjustAdvance(next, new BigDecimal("1181"), accounts)).getMessage())
			.contains("advance ₹1180");
		assertThat(refused(() -> invoices.adjustAdvance(next, new BigDecimal("100"), engineer)).status().value()).isEqualTo(403);
		invoices.adjustAdvance(next, new BigDecimal("1180"), accounts);

		Map<String, Object> adjusted = invoices.get(next, accounts);
		assertThat(adjusted).containsEntry("paymentStatus", "PART_PAID").containsEntry("canAdjustAdvance", false);
		assertThat((BigDecimal) adjusted.get("balance")).isEqualByComparingTo("4720");
		assertThat((BigDecimal) invoices.get(paid, accounts).get("advance")).isEqualByComparingTo("0");
		assertThat(outstanding.outstanding(client)).get().satisfies(v -> assertThat(v).isEqualByComparingTo("4720"));
		List<Map<String, Object>> moves = (List<Map<String, Object>>) adjusted.get("advances");
		assertThat(moves).singleElement().satisfies(a -> assertThat(a).containsEntry("direction", "IN")
			.containsEntry("otherInvoiceId", paid));
		long move = ((Number) moves.get(0).get("id")).longValue();

		// Taking the advance away (the payment reversed, or the credit note withdrawn) while it is adjusted on the next
		// invoice is refused, and nothing changes: the adjustment is reversed first.
		assertThat(refused(() -> invoices.reverseReceipt(receipt, "Cheque bounced at the bank", accounts)).getMessage())
			.contains("adjusted on INV/26-27/0002").contains("before reversing this receipt");
		assertThat(refused(() -> notes.cancel(credit, "Discount was not approved", accounts)).getMessage())
			.contains("before cancelling this credit note");
		assertThat(balance(next)).isEqualByComparingTo("4720");
		assertThat(balance(paid)).isEqualByComparingTo("0");
		assertThat((List<Map<String, Object>>) invoices.get(paid, accounts).get("receipts")).singleElement()
			.satisfies(r -> assertThat(r.get("reversedAt")).isNull());

		// Both invoices are held by the adjustment until it is reversed.
		int version = (Integer) adjusted.get("version");
		assertThat(refused(() -> invoices.cancel(next, version, "Raised by mistake", accounts)).getMessage())
			.contains("Reverse that adjustment first");
		assertThat(refused(() -> invoices.reverseAdvance(move, "short", accounts)).field()).isEqualTo("reason");
		invoices.reverseAdvance(move, "Adjusted on the wrong invoice", accounts);
		assertThat(refused(() -> invoices.reverseAdvance(move, "Adjusted on the wrong invoice", accounts)).status().value())
			.isEqualTo(409);
		assertThat(balance(next)).isEqualByComparingTo("5900");
		assertThat((BigDecimal) invoices.get(paid, accounts).get("advance")).isEqualByComparingTo("1180");
		invoices.cancel(next, version, "Raised by mistake", accounts);
		assertThat(invoices.get(next, accounts)).containsEntry("status", "CANCELLED");

		// With the adjustment reversed, the payment can be reversed: the first invoice owes its value after the note.
		invoices.reverseReceipt(receipt, "Cheque bounced at the bank", accounts);
		assertThat(balance(paid)).isEqualByComparingTo("10620");
	}

	@Test
	void notesNeedAnIssuedInvoiceADateAndAReason() {
		long draft = (long) invoices.create(new InvoiceForm(client, null, TODAY, null, null, null, null, items("100"), false,
				null, null), accounts).get("id");
		assertThat(refused(() -> notes.create(draft, note("CREDIT", "10"), accounts)).status().value()).isEqualTo(409);
		long id = issue("100");
		assertThat(refused(() -> notes.create(id, new NoteService.NoteForm("CREDIT", TODAY.minusDays(1), "Earlier than the invoice",
				BigDecimal.TEN), accounts)).field()).isEqualTo("noteDate");
		assertThat(refused(() -> notes.create(id, new NoteService.NoteForm("CREDIT", null, "short", BigDecimal.TEN), accounts))
			.field()).isEqualTo("reason");
		assertThat(refused(() -> notes.create(id, note("REFUND", "10"), accounts)).field()).isEqualTo("kind");
		assertThat(refused(() -> notes.create(id, note("CREDIT", "10"), engineer)).status().value()).isEqualTo(403);
		assertThat(notes.list("CREDIT", accounts)).isEmpty();
	}

	/* ---------- GST rate typed on the form ---------- */

	@Test
	void theGstRateIsTypedOnTheForm() {
		long id = (long) invoices.create(new InvoiceForm(client, null, TODAY, null, null, null, null, items("1000"), true, null,
				null, new BigDecimal("12")), accounts).get("id");
		Map<String, Object> invoice = invoices.get(id, accounts);
		assertThat((BigDecimal) invoice.get("gstRate")).isEqualByComparingTo("12");
		assertThat((BigDecimal) invoice.get("cgst")).isEqualByComparingTo("60");
		assertThat((BigDecimal) invoice.get("total")).isEqualByComparingTo("1120");
		// A credit note is taxed at the invoice's own rate.
		notes.create(id, note("CREDIT", "100"), accounts);
		assertThat(balance(id)).isEqualByComparingTo("1008");

		assertThat(refused(() -> invoices.create(new InvoiceForm(client, null, TODAY, null, null, null, null, items("1"), true,
				null, null, new BigDecimal("30")), accounts)).field()).isEqualTo("gstRate");
		// Left empty, the company's 18% applies.
		long plain = issue("1000");
		assertThat((BigDecimal) invoices.get(plain, accounts).get("total")).isEqualByComparingTo("1180");

		long kerala = (long) clients.create(clientForm("Palakkad Medical Centre", "Palakkad", "Kerala", null), admin)
			.get("id");
		long q = (long) quotations.create(new QuotationService.QuotationForm(kerala, TODAY, null, null, null, null,
				items("2000"), null, new BigDecimal("5")), accounts).get("id");
		assertThat((BigDecimal) quotations.get(q, accounts).get("igst")).isEqualByComparingTo("100");
		quotations.setStatus(q, "ACCEPTED", 1, accounts);
		long converted = (long) quotations.convert(q, 2, accounts).get("invoiceId");
		assertThat((BigDecimal) invoices.get(converted, accounts).get("gstRate")).isEqualByComparingTo("5");
	}

	/* ---------- Receipts tab and tab counts ---------- */

	@Test
	void receiptsAreListedAndTheTabsAreCounted() {
		assertThat(reports.counts(accounts)).containsEntry("invoices", 0L).containsEntry("quotations", 0L)
			.containsEntry("outstanding", 0L);
		long paid = issue("100");
		long open = issue("200");
		quotations.create(quote(client, "50", null), accounts);
		invoices.receive(paid, new ReceiptForm(null, new BigDecimal("118"), BigDecimal.ZERO, "UPI", "UTR9", null), accounts);

		assertThat(invoices.receipts(accounts)).singleElement().satisfies(r -> assertThat(r)
			.containsEntry("invoiceId", paid).containsEntry("reference", "UTR9").containsEntry("clientName", "KG Hospital"));
		assertThat(reports.counts(accounts)).containsEntry("invoices", 2L).containsEntry("quotations", 1L)
			.containsEntry("outstanding", 1L);
		assertThat(open).isNotEqualTo(paid);
		assertThat(refused(() -> invoices.receipts(engineer)).status().value()).isEqualTo(403);
		assertThat(refused(() -> reports.counts(viewer)).status().value()).isEqualTo(403);
	}

	/* ---------- Expenses ---------- */

	@Test
	void expensesAreListedByMonthWithCategoryTotals() {
		long request = request(client, machine(client, "CF-1", null));
		long travel = (long) expenses.save(null, new ExpenseService.ExpenseForm(TODAY, "TRAVEL", "Bus to Erode and back",
				new BigDecimal("1200"), "TNSTC", "CASH", null, request), accounts).get("id");
		expenses.save(null, new ExpenseService.ExpenseForm(TODAY.minusDays(1), "CALIBRATION", "Piranha calibration",
				new BigDecimal("5000"), "RTI", "BANK_TRANSFER", "UTR1", null), accounts);
		expenses.save(null, new ExpenseService.ExpenseForm(TODAY.minusMonths(1), "OTHER", "Last month",
				new BigDecimal("99"), null, "UPI", null, null), accounts);

		Map<String, Object> month = expenses.list(TODAY.toString().substring(0, 7), null, accounts);
		assertThat((List<?>) month.get("items")).hasSize(2);
		assertThat((BigDecimal) month.get("total")).isEqualByComparingTo("6200");
		@SuppressWarnings("unchecked")
		Map<String, Object> byCategory = (Map<String, Object>) month.get("byCategory");
		assertThat((BigDecimal) byCategory.get("TRAVEL")).isEqualByComparingTo("1200");
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> travelRows = (List<Map<String, Object>>) expenses
			.list(TODAY.toString().substring(0, 7), "TRAVEL", accounts).get("items");
		assertThat(travelRows).singleElement().satisfies(e -> assertThat(e).containsEntry("requestId", request));

		expenses.save(travel, new ExpenseService.ExpenseForm(TODAY, "TRAVEL", "Bus to Erode and back", new BigDecimal("1300"),
				"TNSTC", "CASH", null, request), accounts);
		assertThat((BigDecimal) expenses.list(null, "TRAVEL", accounts).get("total")).isEqualByComparingTo("1300");
		expenses.delete(travel, accounts);
		assertThat((List<?>) expenses.list(null, "TRAVEL", accounts).get("items")).isEmpty();

		ExpenseService.ExpenseForm future = new ExpenseService.ExpenseForm(TODAY.plusDays(1), "TRAVEL", "x", BigDecimal.ONE,
				null, "CASH", null, null);
		assertThat(refused(() -> expenses.save(null, future, accounts)).field()).isEqualTo("expenseDate");
		assertThat(refused(() -> expenses.save(null, new ExpenseService.ExpenseForm(TODAY, "FOOD", "x", BigDecimal.ONE, null,
				"CASH", null, null), accounts)).field()).isEqualTo("category");
		assertThat(refused(() -> expenses.save(null, new ExpenseService.ExpenseForm(TODAY, "OTHER", "x", BigDecimal.ONE, null,
				"CASH", null, 999999L), accounts)).field()).isEqualTo("requestId");
		assertThat(refused(() -> expenses.list(null, null, engineer)).status().value()).isEqualTo(403);
		assertThat(refused(() -> expenses.list("2026-13", null, accounts)).field()).isEqualTo("month");
	}

	/* ---------- Excel export ---------- */

	@Test
	void theWorkbookHasEverySheetForTheAuditor() throws IOException {
		long id = issue("6000");
		notes.create(id, note("CREDIT", "1000"), accounts);
		invoices.receive(id, new ReceiptForm(null, new BigDecimal("5000"), new BigDecimal("100"), "UPI", "UTR77", null),
				accounts);
		expenses.save(null, new ExpenseService.ExpenseForm(TODAY, "TRAVEL", "Fuel & toll <Erode>", new BigDecimal("800"),
				null, "CASH", null, null), accounts);

		ExportService.Workbook book = export.workbook("26-27", accounts);
		assertThat(book.fileName()).isEqualTo("BECQ-accounts-FY26-27.xlsx");
		Map<String, String> parts = unzip(book.bytes());
		assertThat(parts).containsKeys("[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet4.xml");
		assertThat(parts.get("xl/workbook.xml")).contains("Invoices", "Receipts", "Credit &amp; Debit Notes", "Expenses");
		String invoicesSheet = parts.get("xl/worksheets/sheet1.xml");
		assertThat(invoicesSheet).contains("INV/26-27/0001", "KG Hospital", "<v>7080.00</v>", "<v>5000.00</v>", "<v>100.00</v>",
				"<v>1180.00</v>");
		// 7080 - 1180 credit note - 5000 - 100 TDS
		assertThat(invoicesSheet).contains("<v>800.00</v>");
		assertThat(parts.get("xl/worksheets/sheet3.xml")).contains("CN/26-27/0001");
		// Text is escaped, never a formula.
		assertThat(parts.get("xl/worksheets/sheet4.xml")).contains("Fuel &amp; toll &lt;Erode&gt;").doesNotContain("<f>");
		assertThat(parts.get("xl/worksheets/sheet2.xml")).contains("29-11-2026");

		for (SessionUser user : List.of(engineer, viewer)) {
			assertThat(refused(() -> export.workbook("26-27", user)).status().value()).isEqualTo(403);
		}
		assertThat(refused(() -> export.workbook("2026", accounts)).field()).isEqualTo("fy");
	}

	private static Map<String, String> unzip(byte[] bytes) throws IOException {
		Map<String, String> parts = new LinkedHashMap<>();
		try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
			for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
				parts.put(entry.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
			}
		}
		return parts;
	}
}
