package com.becq.qamanager.crm.client;

import java.time.LocalDate;

/**
 * A call, meeting or note with a hospital. {@code planned} makes a call or meeting a follow-up still to be done.
 * {@code equipmentId} ties it to one machine, e.g. why its QA was not done.
 */
public record ActivityForm(String kind, LocalDate date, String body, Long equipmentId, Boolean planned) {
}
