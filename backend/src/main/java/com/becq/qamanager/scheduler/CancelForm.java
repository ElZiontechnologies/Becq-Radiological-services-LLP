package com.becq.qamanager.scheduler;

/** Cancelling a booked visit: the visit's version and why the hospital called it off. */
public record CancelForm(Integer version, String reason) {
}
