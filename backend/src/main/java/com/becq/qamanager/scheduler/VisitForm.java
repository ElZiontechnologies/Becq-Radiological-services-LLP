package com.becq.qamanager.scheduler;

import java.time.LocalDate;

/** Moving a booked visit to the date the hospital asked for. acknowledge accepts a certificate warning. */
public record VisitForm(LocalDate visitDate, Integer version, String reason, Boolean acknowledge) {
}
