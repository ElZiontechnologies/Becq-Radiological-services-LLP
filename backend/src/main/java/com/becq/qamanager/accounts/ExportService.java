package com.becq.qamanager.accounts;

import java.sql.Types;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.Today;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * AC-11: one Excel workbook of a financial year for the auditor, with Invoices, Receipts, Credit & Debit Notes and
 * Expenses sheets. Cancelled invoices and notes are listed too, marked as such, so every number is accounted for.
 */
@Service
public class ExportService {

	private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd-MM-yyyy");

	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final Today today;

	public ExportService(JdbcClient jdbc, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.today = today;
	}

	public record Workbook(String fileName, byte[] bytes) {
	}

	/** Reads in one transaction, so every sheet shows the same moment; the export itself is audited. */
	@Transactional
	public Workbook workbook(String financialYear, SessionUser user) {
		AccountsAccess.requireManage(user);
		int start = Books.financialYearStart(financialYear, today.date());
		String fy = InvoiceMath.financialYear(LocalDate.of(start, 4, 1));
		LocalDate from = LocalDate.of(start, 4, 1);
		LocalDate to = LocalDate.of(start + 1, 3, 31);

		List<XlsxWriter.Sheet> sheets = List.of(
				sheet("Invoices", List.of("Invoice No", "Date", "Due date", "Client Name", "Client GSTIN", "State", "Request ID",
						"Taxable", "CGST", "SGST", "IGST", "Round off", "Total", "Received", "TDS", "Credit notes", "Debit notes",
						"Advance used", "Advance moved out", "Balance", "Status", "Reason for no GST"), """
						SELECT i.invoice_no, i.invoice_date, i.due_date, i.bill_name, i.bill_gstin, i.bill_state, r.request_no,
						       i.taxable, i.cgst, i.sgst, i.igst, i.round_off, i.total,
						       coalesce((SELECT sum(rc.amount) FROM receipt rc WHERE rc.invoice_id = i.id AND rc.reversed_at IS NULL), 0),
						       coalesce((SELECT sum(rc.tds) FROM receipt rc WHERE rc.invoice_id = i.id AND rc.reversed_at IS NULL), 0),
						""" + Books.CREDITS + ", " + Books.DEBITS + ", " + Books.ADVANCE_IN + ", " + Books.ADVANCE_OUT
						+ ", CASE WHEN i.status = 'ISSUED' THEN " + Books.BALANCE
						+ """
						 ELSE 0 END, i.status, i.no_gst_reason
						FROM invoice i LEFT JOIN service_request r ON r.id = i.request_id
						WHERE i.status <> 'DRAFT' AND i.invoice_date BETWEEN :from AND :to
						ORDER BY i.invoice_date, i.invoice_no""", from, to),
				sheet("Receipts", List.of("Receipt No", "Date", "Invoice No", "Client Name", "Amount", "TDS", "Mode", "Reference", "Notes", "Reversed on", "Reversal reason"), """
						SELECT rc.receipt_no, rc.receipt_date, i.invoice_no, i.bill_name, rc.amount, rc.tds, rc.mode, rc.reference, rc.notes,
						       CAST(timezone('Asia/Kolkata', rc.reversed_at) AS date), rc.reverse_reason
						FROM receipt rc JOIN invoice i ON i.id = rc.invoice_id
						WHERE rc.receipt_date BETWEEN :from AND :to
						ORDER BY rc.receipt_date, rc.receipt_no""", from, to),
				sheet("Credit & Debit Notes", List.of("Note No", "Type", "Date", "Invoice No", "Client Name", "Reason", "Taxable",
						"CGST", "SGST", "IGST", "Round off", "Total", "Status"), """
						SELECT n.note_no, n.kind, n.note_date, i.invoice_no, i.bill_name, n.reason, n.taxable, n.cgst, n.sgst,
						       n.igst, n.round_off, n.total, n.status
						FROM invoice_note n JOIN invoice i ON i.id = n.invoice_id
						WHERE n.note_date BETWEEN :from AND :to
						ORDER BY n.note_date, n.note_no""", from, to),
				sheet("Expenses", List.of("Date", "Category", "Description", "Paid to", "Mode", "Reference", "Request ID",
						"Amount"), """
						SELECT e.expense_date, e.category, e.description, e.paid_to, e.mode, e.reference, r.request_no, e.amount
						FROM expense e LEFT JOIN service_request r ON r.id = e.request_id
						WHERE e.expense_date BETWEEN :from AND :to
						ORDER BY e.expense_date, e.id""", from, to),
				sheet("Advance Adjustments", List.of("Date", "Client Name", "From invoice", "To invoice", "Amount", "Reversed on",
						"Reversal reason"), """
						SELECT a.adjust_date, c.name, f.invoice_no, t.invoice_no, a.amount, CAST(timezone('Asia/Kolkata', a.reversed_at) AS date), a.reverse_reason
						FROM advance_adjustment a JOIN client c ON c.id = a.client_id
						JOIN invoice f ON f.id = a.from_invoice_id JOIN invoice t ON t.id = a.to_invoice_id
						WHERE a.adjust_date BETWEEN :from AND :to
						ORDER BY a.adjust_date, a.id""", from, to));
		audit.record(user, "EXPORT", "ACCOUNTS", 0, Map.of("financialYear", fy));
		return new Workbook("BECQ-accounts-FY" + fy + ".xlsx", XlsxWriter.write(sheets));
	}

	/** Each row in column order (by position, so unnamed columns never clash); dates as dd-MM-yyyy text. */
	private XlsxWriter.Sheet sheet(String name, List<String> header, String sql, LocalDate from, LocalDate to) {
		List<List<Object>> rows = jdbc.sql(sql)
			.param("from", from)
			.param("to", to)
			.query((rs, n) -> {
				List<Object> cells = new ArrayList<>();
				for (int c = 1; c <= rs.getMetaData().getColumnCount(); c++) {
					Object value = rs.getMetaData().getColumnType(c) == Types.DATE ? rs.getObject(c, LocalDate.class)
							: rs.getObject(c);
					cells.add(value instanceof LocalDate date ? date.format(DAY) : value);
				}
				return cells;
			})
			.list();
		return new XlsxWriter.Sheet(name, header, rows);
	}
}
