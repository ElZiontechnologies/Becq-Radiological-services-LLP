package com.becq.qamanager.compliance.registers;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.function.BiConsumer;

/**
 * A simple Compliance list (scope, signatories, PT/ILC, ...): its table, fields and extra rules.
 *
 * @param check  rules across fields, run after each field is valid; throw ComplianceException to reject
 * @param derive adds computed values (status, flags) to each row for the screen, given today's date
 */
public record Register(String key, String table, List<Field> fields, String orderBy,
		java.util.function.Consumer<Map<String, Object>> check, BiConsumer<Map<String, Object>, LocalDate> derive) {
}
