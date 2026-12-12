package com.becq.qamanager.reports;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Company details, numbering and fixed text printed on every report. Issued reports keep a copy of
 * the settings they were issued with. The image ids are changed only through the image endpoints.
 * {@code companyGstin} and {@code nablCertificate} come from Settings → Company profile and are not changed here.
 *
 * @param ulrPrefix everything in the ULR before the running number
 * @param ulrNext   running number of the next ULR
 */
public record ReportSettings(
		@NotBlank @Size(max = 200) String companyName,
		@NotNull @Size(max = 200) String companyTagline,
		@NotNull @Size(max = 500) String companyAddress,
		@NotNull @Size(max = 80) String companyPhone,
		@NotNull @Size(max = 200) String companyEmail,
		@NotNull @Size(max = 200) String companyWebsite,
		@NotNull @Pattern(regexp = "[A-Za-z0-9/-]{0,40}", message = "use letters, digits, / or - only") String ulrPrefix,
		@Min(1) long ulrNext,
		@Min(1) @Max(12) int ulrDigits,
		@NotNull @Pattern(regexp = "[A-Za-z0-9-]{1,20}", message = "use 1-20 letters, digits or -") String qaPrefix,
		@Min(1) @Max(60) int qaFrequencyMonths,
		@NotBlank @Size(max = 1000) String testStandard,
		@NotNull @Size(max = 4000) String reportNotes,
		@NotNull @Size(max = 120) String signatoryName,
		@NotNull @Size(max = 60) String signatoryTitle,
		@NotNull @Size(max = 160) String signatoryDesignation,
		Long qrImageId,
		Long signatureImageId,
		Long sealImageId,
		Long nablImageId,
		String companyGstin,
		String nablCertificate) {

	public enum Image { QR, SIGNATURE, SEAL, NABL }
}
