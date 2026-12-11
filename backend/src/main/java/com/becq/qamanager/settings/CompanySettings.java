package com.becq.qamanager.settings;

import java.util.LinkedHashMap;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Settings;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The company details Accounts does not edit: the bank (printed on invoices), accounts_profile's newer columns and the
 * shared app_setting values. Name, address, phone, email, GSTIN and PAN stay with /api/accounts/profile.
 */
@Service
public class CompanySettings {

	public record CompanyForm(String tagline, String city, String state, String pincode, String website,
			String aerbAuthorisation, String nablCertificate, String bankName, String bankAccount, String bankIfsc,
			String bankBranch, String upiId, String companyStateCode, Integer qaFrequencyMonths, Integer dueSoonDays,
			String publicBaseUrl) {
	}

	private final JdbcClient jdbc;
	private final ActivityLog activity;
	private final Settings settings;

	public CompanySettings(JdbcClient jdbc, ActivityLog activity, Settings settings) {
		this.jdbc = jdbc;
		this.activity = activity;
		this.settings = settings;
	}

	public Map<String, Object> get(SessionUser me) {
		UserAdminService.requireAdmin(me);
		Map<String, Object> out = new LinkedHashMap<>(jdbc.sql("""
				SELECT tagline, city, state, pincode, website, aerb_authorisation AS "aerbAuthorisation",
				       nabl_certificate AS "nablCertificate", bank_name AS "bankName", bank_account AS "bankAccount",
				       bank_ifsc AS "bankIfsc", bank_branch AS "bankBranch", upi_id AS "upiId"
				FROM accounts_profile WHERE id = 1""")
			.query((rs, n) -> {
				Map<String, Object> row = new LinkedHashMap<>();
				for (String key : new String[] { "tagline", "city", "state", "pincode", "website", "aerbAuthorisation",
						"nablCertificate", "bankName", "bankAccount", "bankIfsc", "bankBranch", "upiId" }) {
					row.put(key, rs.getString(key));
				}
				return row;
			})
			.single());
		out.put("companyStateCode", setting("company_state_code", "33"));
		// A stored value that is not a number falls back to the default instead of breaking the page.
		out.put("qaFrequencyMonths", settings.qaFrequencyMonths());
		out.put("dueSoonDays", settings.dueSoonDays());
		out.put("publicBaseUrl", setting("public_base_url", ""));
		return out;
	}

	@Transactional
	public Map<String, Object> save(CompanyForm f, SessionUser me) {
		UserAdminService.requireAdmin(me);
		String pincode = text(f.pincode(), 6, "pincode");
		if (!pincode.isEmpty() && !pincode.matches("\\d{6}")) {
			throw ApiException.invalid("pincode", "PIN code is 6 digits");
		}
		String stateCode = text(f.companyStateCode(), 2, "companyStateCode");
		if (!stateCode.matches("\\d{2}")) {
			throw ApiException.invalid("companyStateCode", "GST state code is 2 digits, e.g. 33 for Tamil Nadu");
		}
		String ifsc = text(f.bankIfsc(), 11, "bankIfsc").toUpperCase(java.util.Locale.ROOT);
		if (!ifsc.isEmpty() && !ifsc.matches("[A-Z]{4}0[A-Z0-9]{6}")) {
			throw ApiException.invalid("bankIfsc", "IFSC must be 11 characters like SBIN0001234");
		}
		String baseUrl = text(f.publicBaseUrl(), 300, "publicBaseUrl");
		if (!baseUrl.isEmpty() && !baseUrl.matches("https?://[^\\s/?#]+(/[^\\s?#]*)?")) {
			throw ApiException.invalid("publicBaseUrl", "Enter the site address starting with http:// or https://");
		}
		jdbc.sql("""
				UPDATE accounts_profile SET tagline = :tagline, city = :city, state = :state, pincode = :pincode,
				       website = :website, aerb_authorisation = :aerb, nabl_certificate = :nabl, bank_name = :bankName,
				       bank_account = :bankAccount, bank_ifsc = :ifsc, bank_branch = :branch, upi_id = :upi, updated_at = now()
				WHERE id = 1""")
			.param("tagline", text(f.tagline(), 160, "tagline"))
			.param("city", text(f.city(), 80, "city"))
			.param("state", text(f.state(), 60, "state"))
			.param("pincode", pincode)
			.param("website", text(f.website(), 120, "website"))
			.param("aerb", text(f.aerbAuthorisation(), 60, "aerbAuthorisation"))
			.param("nabl", text(f.nablCertificate(), 60, "nablCertificate"))
			.param("bankName", text(f.bankName(), 120, "bankName"))
			.param("bankAccount", text(f.bankAccount(), 40, "bankAccount"))
			.param("ifsc", ifsc)
			.param("branch", text(f.bankBranch(), 120, "bankBranch"))
			.param("upi", text(f.upiId(), 80, "upiId"))
			.update();
		put("company_state_code", stateCode);
		int frequency = positive(f.qaFrequencyMonths(), 1, 60, "qaFrequencyMonths");
		put("qa_frequency_months", String.valueOf(frequency));
		// Report settings shows the same "Periodic QA frequency"; both pages edit one value.
		jdbc.sql("UPDATE report_settings SET qa_frequency_months = :months, updated_at = now() WHERE id = 1")
			.param("months", frequency)
			.update();
		put("due_soon_days", String.valueOf(positive(f.dueSoonDays(), 1, 365, "dueSoonDays")));
		put("public_base_url", baseUrl);
		activity.record(me, "Updated company settings");
		return get(me);
	}

	private String setting(String key, String fallback) {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = :key")
			.param("key", key)
			.query(String.class)
			.optional()
			.orElse(fallback);
	}

	private void put(String key, String value) {
		jdbc.sql("""
				INSERT INTO app_setting (key, value) VALUES (:key, :value)
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""")
			.param("key", key)
			.param("value", value)
			.update();
	}

	private static String text(String value, int max, String field) {
		String text = value == null ? "" : value.trim();
		if (text.length() > max) {
			throw ApiException.invalid(field, "Keep this under " + (max + 1) + " characters");
		}
		return text;
	}

	private static int positive(Integer value, int min, int max, String field) {
		if (value == null || value < min || value > max) {
			throw ApiException.invalid(field, "Enter a number from " + min + " to " + max);
		}
		return value;
	}
}
