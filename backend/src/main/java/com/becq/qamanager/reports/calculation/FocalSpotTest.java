package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Measured focal spot sizes against the stated sizes plus the allowed margin. */
public record FocalSpotTest() implements QaTest<FocalSpotTest.Readings> {

	/** {@code ss}/{@code sm}: small focus stated/measured; {@code ls}/{@code lm}: large focus. */
	public record Readings(String ffd, String ss, String sm, String ls, String lm, String na) implements QaTest.ReadingSet {
	}

	@Override public String key() { return "focal"; }
	@Override public String title() { return "Effective Focal Spot Size"; }
	@Override public String tolerance() { return "+0.5f for f < 0.8 mm · +0.4f for 0.8 ≤ f ≤ 1.5 mm · +0.3f for f > 1.5 mm"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("60", "", "", "", "", null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		return Map.of("sl", fmt(allowedMax(parse(r.ss())), 2), "ll", fmt(allowedMax(parse(r.ls())), 2));
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "FFD = " + orDash(r.ffd()) + " cm";
		List<String> measured = new ArrayList<>();
		boolean pass = true;
		for (String[] focus : new String[][] { { "Small", r.ss(), r.sm() }, { "Large", r.ls(), r.lm() } }) {
			BigDecimal stated = parse(focus[1]);
			BigDecimal actual = parse(focus[2]);
			if (stated != null && actual != null) {
				pass &= le(actual, allowedMax(stated));
				measured.add(focus[0] + " " + fmt(actual, 1) + " mm");
			}
		}
		if (measured.isEmpty()) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), pass, String.join(" · ", measured), tolerance(), spec));
	}

	private static BigDecimal allowedMax(BigDecimal stated) {
		if (stated == null) {
			return null;
		}
		String margin = lt(stated, of("0.8")) ? "1.5" : le(stated, of("1.5")) ? "1.4" : "1.3";
		return stated.multiply(of(margin));
	}
}
