package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** CBCT dose index against the manufacturer's stated value. */
public record CtdiTest() implements QaTest<CtdiTest.Readings> {

	public record Readings(String kvp, String ma, String stated, String measured, String na) implements QaTest.ReadingSet {
	}

	private static final BigDecimal LIMIT_PCT = of("20");

	@Override public String key() { return "ctdi"; }
	@Override public String title() { return "Radiation Dose Test (CTDIw)"; }
	@Override public String tolerance() { return "± 20 % of the stated value"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("", "", "", "", null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		BigDecimal deviation = deviationPct(r);
		return Map.of("dev", deviation == null ? DASH : fmt(deviation, 1) + " %");
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "As per technical specification";
		BigDecimal deviation = deviationPct(r);
		if (deviation == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		return List.of(TestResult.of(title(), le(deviation.abs(), LIMIT_PCT),
				fmt(parse(r.measured()), 3) + " mGy", tolerance(), spec));
	}

	private static BigDecimal deviationPct(Readings r) {
		BigDecimal stated = parse(r.stated());
		BigDecimal measured = parse(r.measured());
		if (measured == null || !usable(stated)) {
			return null;
		}
		return measured.subtract(stated).divide(stated, MC).multiply(HUNDRED);
	}
}
