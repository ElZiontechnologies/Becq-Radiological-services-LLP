package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;

/** Finest bar pattern resolved on the monitor. */
public record HighContrastTest() implements QaTest<HighContrastTest.Readings> {

	public record Readings(String kvp, String val, String na) implements QaTest.ReadingSet {
	}

	@Override public String key() { return "highc"; }
	@Override public String title() { return "High Contrast Sensitivity"; }
	@Override public String tolerance() { return "1.5 lp/mm pattern must be resolved"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("", "", null);
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = r.kvp() == null || r.kvp().isBlank() ? DASH : r.kvp().trim() + " kVp";
		BigDecimal resolved = parse(r.val());
		if (resolved == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), ge(resolved, of("1.5")), fmt(resolved, 1) + " lp/mm", tolerance(), spec));
	}
}
