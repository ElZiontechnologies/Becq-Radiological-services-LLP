package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import org.springframework.format.annotation.DateTimeFormat;

/** The type is fixed by the system, so the form only sends the certificate details. Fields sent with the add/edit form (multipart, next to the optional file). Dates are yyyy-MM-dd. */
public record AuthorisationForm(String certificateNo,
		@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validFrom,
		@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validUntil, String remarks) {
}
