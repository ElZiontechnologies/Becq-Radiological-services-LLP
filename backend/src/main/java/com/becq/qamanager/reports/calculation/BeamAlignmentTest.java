package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;

public record BeamAlignmentTest() implements QaTest<BeamAlignmentTest.Readings> {

	public record Readings(String ffd, String kvp, String mas, String tilt, String na) implements QaTest.ReadingSet {
	}

	private static final BigDecimal LIMIT_DEGREES = of("1.5");

	@Override public String key() { return "beam"; }
	@Override public String title() { return "Central Beam Alignment"; }
	@Override public String tolerance() { return "Tilt < 1.5°"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("100", "60", "20", "", null);
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp";
		BigDecimal tilt = parse(r.tilt());
		if (tilt == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), lt(tilt, LIMIT_DEGREES), fmt(tilt, 1) + "°", tolerance(), spec));
	}
}
