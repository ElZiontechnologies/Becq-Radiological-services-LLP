package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import org.springframework.format.annotation.DateTimeFormat;

/** Fields sent with the add/edit form (multipart, next to the optional file). Dates are yyyy-MM-dd. */
public record AuthorisationForm(String authorisationType, String authorisationNo,
		@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validFrom,
		@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validUntil, String remarks) {
}
