package com.becq.qamanager.reports.calculation;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;

/**
 * What a reading can be at all, checked before any test is rated; the tests' own formulas and tolerances are not
 * touched. Every reading is a magnitude, so none is negative, and each has a ceiling far above anything measured.
 */
final class ReadingLimits {

	private static final BigDecimal DEFAULT_MAX = new BigDecimal("1000000");

	/** Ceilings by field name, where one fits better than the default. */
	private static final Map<String, BigDecimal> MAX = Map.ofEntries(limit("kvp", 200), limit("kv", 200),
			limit("tilt", 90), limit("ffd", 1000), limit("dist", 1000), limit("ss", 20), limit("sm", 20),
			limit("ls", 20), limit("lm", 20), limit("tf", 100), limit("hvl", 100), limit("comp", 100),
			limit("fib", 100), limit("cal", 100), limit("mass", 100));

	/** Fields that hold words: names, choices and why a test was not done. */
	private static final Set<String> WORDS = Set.of("na", "n", "c", "st", "meter", "valid", "target", "aec", "timeApplies");

	/** Settings of a whole test may say more than a number, such as "70-90" or "Auto"; a number there is still checked. */
	private static final Set<String> SETTINGS = Set.of("ffd", "kvp", "mas", "ma", "time", "workload");

	private static final Pattern GROUPED = Pattern.compile("[0-9]{1,3}(,[0-9]{2,3})*,[0-9]{3}([.][0-9]*)?");

	private ReadingLimits() {
	}

	private static Map.Entry<String, BigDecimal> limit(String field, int max) {
		return Map.entry(field, BigDecimal.valueOf(max));
	}

	/** What is wrong with a test's readings, e.g. "-5 is not a possible reading"; empty when nothing is. */
	static List<String> problems(JsonNode readings) {
		Set<String> problems = new LinkedHashSet<>();
		readings.properties().forEach(field -> check(field.getKey(), field.getValue(), true, problems));
		return new ArrayList<>(problems);
	}

	private static void check(String field, JsonNode value, boolean top, Set<String> problems) {
		if (WORDS.contains(field) || value.isNull()) {
			return;
		}
		if (value.isArray()) {
			value.forEach(item -> check(field, item, false, problems));
			return;
		}
		if (value.isObject()) {
			value.properties().forEach(inner -> check(inner.getKey(), inner.getValue(), false, problems));
			return;
		}
		String text = value.asString().trim();
		if (text.isEmpty()) {
			return;
		}
		// A comma only groups thousands (1,500 or 1,00,000): "1,5" typed for 1.5 would otherwise be read as 15.
		BigDecimal number = text.contains(",") && !GROUPED.matcher(text).matches() ? null : Num.parse(text);
		if (number == null) {
			if (!top || !SETTINGS.contains(field)) {
				problems.add("\"" + text + "\" is not a number");
			}
		}
		else if (number.signum() < 0 || number.compareTo(MAX.getOrDefault(field, DEFAULT_MAX)) > 0) {
			problems.add(text + " is not a possible reading");
		}
	}
}
