package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** Total filtration against the minimum for the kVp it was measured at. */
public record FiltrationTest(String kvp) implements QaTest<FiltrationTest.Readings> {

	public record Readings(String kvp, String tf, String hvl, String na) implements QaTest.ReadingSet {
	}

	@Override public String key() { return "filtration"; }
	@Override public String title() { return "Total Filtration"; }
	@Override public String tolerance() { return "1.5 mm Al for kVp ≤ 70 · 2.0 mm Al for 70 < kVp ≤ 100 · 2.5 mm Al for kVp > 100"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings(kvp, "", "", null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		BigDecimal kv = parse(r.kvp());
		return Map.of("req", kv == null ? DASH : plain(required(kv)) + " mm Al");
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp";
		BigDecimal kv = parse(r.kvp());
		BigDecimal total = parse(r.tf());
		if (kv == null || total == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		BigDecimal hvl = parse(r.hvl());
		String measured = fmt(total, 2) + " mm Al" + (hvl == null ? "" : " (HVL " + fmt(hvl, 2) + " mm Al)");
		return List.of(TestResult.of(title(), ge(total, required(kv)), measured, tolerance(), spec));
	}

	static BigDecimal required(BigDecimal kvp) {
		return le(kvp, of("70")) ? of("1.5") : le(kvp, of("100")) ? of("2.0") : of("2.5");
	}
}
