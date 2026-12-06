package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;

/** Smallest hole clearly resolved on the monitor. */
public record LowContrastTest() implements QaTest<LowContrastTest.Readings> {

	public record Readings(String kvp, String val, String na) implements QaTest.ReadingSet {
	}

	@Override public String key() { return "lowc"; }
	@Override public String title() { return "Low Contrast Sensitivity"; }
	@Override public String tolerance() { return "3.0 mm hole pattern must be resolved"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("", "", null);
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = r.kvp() == null || r.kvp().isBlank() ? DASH : r.kvp().trim() + " kVp";
		BigDecimal hole = parse(r.val());
		if (hole == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), le(hole, of("3")), fmt(hole, 1) + " mm", tolerance(), spec));
	}
}
