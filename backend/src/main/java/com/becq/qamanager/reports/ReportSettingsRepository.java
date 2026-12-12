package com.becq.qamanager.reports;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ReportSettingsRepository {

	public record StoredImage(String contentType, byte[] data) {
	}

	private final JdbcClient jdbc;

	public ReportSettingsRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public ReportSettings get() {
		return jdbc.sql(SELECT).query(ReportSettingsRepository::map).single();
	}

	/** The report settings with the GSTIN and NABL certificate no. of the Company profile, whose address, phone and email
	 *  stand in for the report's own when those are blank. */
	private static final String SELECT = """
			SELECT s.*, p.gstin AS company_gstin, p.nabl_certificate,
			       p.address AS profile_address, p.phone AS profile_phone, p.email AS profile_email
			FROM report_settings s
			LEFT JOIN accounts_profile p ON p.id = 1
			WHERE s.id = 1""";

	public void update(ReportSettings s) {
		jdbc.sql("""
				UPDATE report_settings SET
				    company_name = :companyName, company_tagline = :companyTagline, company_address = :companyAddress,
				    company_phone = :companyPhone, company_email = :companyEmail, company_website = :companyWebsite,
				    ulr_prefix = :ulrPrefix, ulr_next = :ulrNext, ulr_digits = :ulrDigits,
				    qa_prefix = :qaPrefix, qa_frequency_months = :qaFrequencyMonths,
				    test_standard = :testStandard, report_notes = :reportNotes,
				    signatory_name = :signatoryName, signatory_title = :signatoryTitle,
				    signatory_designation = :signatoryDesignation, updated_at = now()
				WHERE id = 1""")
			.paramSource(s)
			.update();
		// Company profile shows the same "Periodic QA frequency"; both pages edit one value, which sets every due date.
		jdbc.sql("""
				INSERT INTO app_setting (key, value) VALUES ('qa_frequency_months', :months)
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""")
			.param("months", String.valueOf(s.qaFrequencyMonths()))
			.update();
	}

	/** Loads the settings and locks the row until the transaction ends, so no ULR is taken meanwhile. */
	public ReportSettings getForUpdate() {
		return jdbc.sql(SELECT + " FOR UPDATE OF s").query(ReportSettingsRepository::map).single();
	}

	/**
	 * The highest running number already used under this prefix and number of digits, on a QA report or in the ULR
	 * register (imported reports included).
	 */
	public Optional<Long> highestUlrNumber(String prefix, int digits) {
		return jdbc.sql("""
				SELECT max(CAST(substr(u, length(:prefix) + 1) AS bigint))
				FROM (SELECT ulr AS u FROM qa_report WHERE ulr IS NOT NULL
				      UNION SELECT ulr_no FROM service_request_item WHERE ulr_no IS NOT NULL) used
				WHERE left(u, length(:prefix)) = :prefix AND length(u) = length(:prefix) + :digits
				  AND substr(u, length(:prefix) + 1) ~ '^[0-9]+$'""")
			.param("prefix", prefix)
			.param("digits", digits)
			.query(Long.class)
			.optional();
	}

	/** Takes the next ULR. The row stays locked until the transaction ends, so ULRs are never duplicated or skipped. */
	public String takeUlr() {
		return jdbc.sql("""
				UPDATE report_settings SET ulr_next = ulr_next + 1, updated_at = now()
				WHERE id = 1
				RETURNING ulr_prefix, ulr_next - 1 AS number, ulr_digits""")
			.query((rs, n) -> {
				long number = rs.getLong("number");
				int digits = rs.getInt("ulr_digits");
				if (!fits(number, digits)) {
					// Thrown inside the issue: the counter goes back with it and nothing is issued.
					throw new ReportExceptions.NotReady(List.of("The next ULR number " + number + " has more than " + digits
							+ " digits. Raise the digits in Settings → Report settings & ULR"));
				}
				return ulr(rs.getString("ulr_prefix"), number, digits);
			})
			.single();
	}

	/** Whether a running number is written in the digits without being cut. */
	public static boolean fits(long number, int digits) {
		return String.valueOf(number).length() <= digits;
	}

	/** A ULR as it is issued: the prefix and the running number padded with zeros to the digits. */
	public static String ulr(String prefix, long number, int digits) {
		return prefix + String.format("%0" + digits + "d", number);
	}

	/** Stores a new image and points the settings at it. Earlier images stay for the reports issued with them. */
	public long replaceImage(ReportSettings.Image kind, String contentType, byte[] data, long userId) {
		long id = jdbc.sql("""
				INSERT INTO report_image (kind, content_type, data, created_by)
				VALUES (:kind, :contentType, :data, :userId)
				RETURNING id""")
			.param("kind", kind.name())
			.param("contentType", contentType)
			.param("data", data)
			.param("userId", userId)
			.query(Long.class)
			.single();
		setImage(kind, id);
		return id;
	}

	public void removeImage(ReportSettings.Image kind) {
		setImage(kind, null);
	}

	public Optional<StoredImage> image(long id) {
		return jdbc.sql("SELECT content_type, data FROM report_image WHERE id = :id")
			.param("id", id)
			.query((rs, n) -> new StoredImage(rs.getString("content_type"), rs.getBytes("data")))
			.optional();
	}

	private void setImage(ReportSettings.Image kind, Long id) {
		String column = switch (kind) {
			case QR -> "qr_image_id";
			case SIGNATURE -> "signature_image_id";
			case SEAL -> "seal_image_id";
			case NABL -> "nabl_image_id";
		};
		jdbc.sql("UPDATE report_settings SET " + column + " = :id, updated_at = now() WHERE id = 1")
			.param("id", id, java.sql.Types.BIGINT)
			.update();
	}

	private static ReportSettings map(ResultSet rs, int rowNum) throws SQLException {
		return new ReportSettings(
				rs.getString("company_name"), rs.getString("company_tagline"), or(rs, "company_address", "profile_address"),
				or(rs, "company_phone", "profile_phone"), or(rs, "company_email", "profile_email"), rs.getString("company_website"),
				rs.getString("ulr_prefix"), rs.getLong("ulr_next"), rs.getInt("ulr_digits"),
				rs.getString("qa_prefix"), rs.getInt("qa_frequency_months"),
				rs.getString("test_standard"), rs.getString("report_notes"),
				rs.getString("signatory_name"), rs.getString("signatory_title"), rs.getString("signatory_designation"),
				rs.getObject("qr_image_id", Long.class), rs.getObject("signature_image_id", Long.class),
				rs.getObject("seal_image_id", Long.class), rs.getObject("nabl_image_id", Long.class),
				blankToNull(rs.getString("company_gstin")), blankToNull(rs.getString("nabl_certificate")));
	}

	/** The column, or the fallback column when the first is blank. */
	private static String or(ResultSet rs, String column, String fallback) throws SQLException {
		String value = rs.getString(column);
		if (value != null && !value.isBlank()) {
			return value;
		}
		String other = rs.getString(fallback);
		return other == null ? "" : other;
	}

	private static String blankToNull(String value) {
		return value == null || value.isBlank() ? null : value.trim();
	}
}
