package com.becq.qamanager.scheduler;

/** Staff Management assigning or changing a visit's engineer. acknowledge accepts a certificate warning. */
public record EngineerForm(Long engineerId, Integer version, String reason, Boolean acknowledge) {
}
