package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** Congruence of the radiation and optical fields, as % of FFD. */
public record CongruenceTest() implements QaTest<CongruenceTest.Readings> {

	public record Readings(String ffd, String kvp, String mas, String x, String y, String na) implements QaTest.ReadingSet {
	}

	private static final BigDecimal LIMIT_PCT = of("2");

	@Override public String key() { return "congruence"; }
	@Override public String title() { return "Congruence of Radiation & Optical Field"; }
	@Override public String tolerance() { return "|X| + |X′| ≤ 2% of FFD and |Y| + |Y′| ≤ 2% of FFD"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("100", "60", "20", "", "", null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		return Map.of("px", percent(r.x(), r.ffd()), "py", percent(r.y(), r.ffd()));
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp";
		BigDecimal px = percentOfFfd(r.x(), r.ffd());
		BigDecimal py = percentOfFfd(r.y(), r.ffd());
		if (px == null || py == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), le(px, LIMIT_PCT) && le(py, LIMIT_PCT),
				"X: " + fmt(px, 2) + "% · Y: " + fmt(py, 2) + "%", tolerance(), spec));
	}

	private static BigDecimal percentOfFfd(String shift, String ffd) {
		BigDecimal ratio = div(parse(shift), parse(ffd));
		return ratio == null ? null : ratio.multiply(HUNDRED);
	}

	private static String percent(String shift, String ffd) {
		BigDecimal value = percentOfFfd(shift, ffd);
		return value == null ? DASH : fmt(value, 2) + " %";
	}
}
