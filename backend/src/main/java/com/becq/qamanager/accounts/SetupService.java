package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** BECQ's invoice details, kept here until the Settings module exists. */
@Service
public class SetupService {

	private static final Pattern GSTIN = Pattern.compile("^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$");
	private static final Pattern PAN = Pattern.compile("^[A-Z]{5}[0-9]{4}[A-Z]$");
	private static final Pattern IFSC = Pattern.compile("^[A-Z]{4}0[A-Z0-9]{6}$");
	private static final Pattern SAC = Pattern.compile("^[0-9]{4,8}$");

	private final JdbcClient jdbc;
	private final CrmAudit audit;

	public SetupService(JdbcClient jdbc, CrmAudit audit) {
		this.jdbc = jdbc;
		this.audit = audit;
	}

	/* ---------- BECQ's details ---------- */

	public Map<String, Object> profile(SessionUser user) {
		AccountsAccess.requireView(user);
		Map<String, Object> profile = profile();
		profile.put("canManage", AccountsAccess.canManage(user));
		return profile;
	}

	Map<String, Object> profile() {
		Map<String, Object> row = jdbc.sql("""
				SELECT company_name AS "companyName", address, phone, email, gstin, pan, bank_name AS "bankName",
				       bank_account AS "bankAccount", bank_ifsc AS "bankIfsc", bank_branch AS "bankBranch", upi_id AS "upiId",
				       sac_code AS "sacCode", gst_rate AS "gstRate", invoice_prefix AS "invoicePrefix",
				       payment_days AS "paymentDays", terms
				FROM accounts_profile WHERE id = 1""")
			.query(JsonRow.MAPPER)
			.single();
		row.put("companyStateCode", companyStateCode());
		return row;
	}

	/** Same state as this decides CGST + SGST or IGST. The Settings module owns it; Accounts only reads it. */
	String companyStateCode() {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = 'company_state_code'")
			.query(String.class)
			.optional()
			.orElse("33");
	}

	@Transactional
	public Map<String, Object> saveProfile(ProfileForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		String gstin = upper(Checks.text(form.gstin(), 15, "gstin", "GSTIN"));
		if (gstin != null && !GSTIN.matcher(gstin).matches()) {
			throw ApiException.invalid("gstin", "GSTIN must be 15 characters like 33AABCB1234F1Z5");
		}
		if (gstin != null && !gstin.startsWith(companyStateCode())) {
			throw ApiException.invalid("gstin", "GSTIN must start with the company's state code " + companyStateCode());
		}
		String pan = upper(Checks.text(form.pan(), 10, "pan", "PAN"));
		if (pan != null && !PAN.matcher(pan).matches()) {
			throw ApiException.invalid("pan", "PAN must be 10 characters like AABCB1234F");
		}
		if (pan != null && gstin != null && !gstin.substring(2, 12).equals(pan)) {
			throw ApiException.invalid("pan", "PAN must match characters 3 to 12 of the GSTIN");
		}
		String ifsc = upper(Checks.text(form.bankIfsc(), 11, "bankIfsc", "IFSC"));
		if (ifsc != null && !IFSC.matcher(ifsc).matches()) {
			throw ApiException.invalid("bankIfsc", "IFSC must be 11 characters like SBIN0001234");
		}
		String sac = Checks.required(form.sacCode(), 8, "sacCode", "SAC code");
		if (!SAC.matcher(sac).matches()) {
			throw ApiException.invalid("sacCode", "SAC code has 4 to 8 digits");
		}
		BigDecimal rate = form.gstRate();
		if (rate == null || rate.signum() < 0 || rate.compareTo(BigDecimal.valueOf(28)) > 0) {
			throw ApiException.invalid("gstRate", "GST rate must be between 0 and 28");
		}
		String prefix = upper(Checks.required(form.invoicePrefix(), 10, "invoicePrefix", "Invoice prefix"));
		if (!prefix.matches("[A-Z0-9-]+")) {
			throw ApiException.invalid("invoicePrefix", "Use letters, numbers and - only");
		}
		int days = form.paymentDays() == null ? 30 : form.paymentDays();
		if (days < 0 || days > 365) {
			throw ApiException.invalid("paymentDays", "Payment days must be between 0 and 365");
		}
		jdbc.sql("""
				UPDATE accounts_profile SET company_name = :name, address = :address, phone = :phone, email = :email,
				    gstin = :gstin, pan = :pan, bank_name = :bankName, bank_account = :bankAccount, bank_ifsc = :ifsc,
				    bank_branch = :branch, upi_id = :upi, sac_code = :sac, gst_rate = :rate, invoice_prefix = :prefix,
				    payment_days = :days, terms = :terms, updated_at = now()
				WHERE id = 1""")
			.param("name", orEmpty(Checks.text(form.companyName(), 160, "companyName", "Company name")))
			.param("address", orEmpty(Checks.text(form.address(), 400, "address", "Address")))
			.param("phone", orEmpty(Checks.text(form.phone(), 40, "phone", "Phone")))
			.param("email", orEmpty(Checks.text(form.email(), 120, "email", "Email")))
			.param("gstin", orEmpty(gstin))
			.param("pan", orEmpty(pan))
			.param("bankName", orEmpty(Checks.text(form.bankName(), 120, "bankName", "Bank name")))
			.param("bankAccount", orEmpty(Checks.text(form.bankAccount(), 40, "bankAccount", "Account number")))
			.param("ifsc", orEmpty(ifsc))
			.param("branch", orEmpty(Checks.text(form.bankBranch(), 120, "bankBranch", "Branch")))
			.param("upi", orEmpty(Checks.text(form.upiId(), 80, "upiId", "UPI ID")))
			.param("sac", sac)
			.param("rate", rate)
			.param("prefix", prefix)
			.param("days", days)
			.param("terms", orEmpty(Checks.text(form.terms(), 2000, "terms", "Terms")))
			.update();
		audit.record(user, "UPDATE", "ACCOUNTS_PROFILE", 1, Map.of("gstRate", rate.toPlainString(), "sacCode", sac));
		return profile();
	}

	private static String upper(String value) {
		return value == null ? null : value.toUpperCase(Locale.ROOT);
	}

	private static String orEmpty(String value) {
		return value == null ? "" : value;
	}
}
