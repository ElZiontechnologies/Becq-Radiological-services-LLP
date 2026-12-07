package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** Mammography: first HVL must be at least kVp/100 mm Al. */
public record MammoHvlTest() implements QaTest<MammoHvlTest.Readings> {

	/** {@code comp}: aluminium equivalence of the compression device, for the record only. */
	public record Readings(String kvp, String mas, String target, String hvl, String comp, String na)
			implements QaTest.ReadingSet {
	}

	@Override public String key() { return "hvlm"; }
	@Override public String title() { return "Total Filtration (HVL) & Compression Device"; }
	@Override public String tolerance() { return "First HVL ≥ 0.3 mm Al at 30 kVp · ≥ 0.4 at 40 kVp · ≥ 0.5 at 50 kVp (kVp/100)"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("30", "100", "Mo/Mo", "", "", null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		BigDecimal kv = parse(r.kvp());
		return Map.of("req", kv == null ? DASH : fmt(required(kv), 2) + " mm Al");
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String name = "Total Filtration";
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp, " + orDash(r.mas()) + " mAs";
		BigDecimal kv = parse(r.kvp());
		BigDecimal hvl = parse(r.hvl());
		if (kv == null || hvl == null) {
			return List.of(TestResult.pending(name, tolerance(), spec));
		}
		return List.of(TestResult.of(name, ge(hvl, required(kv)), "HVL " + fmt(hvl, 3) + " mm Al", tolerance(), spec));
	}

	private static BigDecimal required(BigDecimal kvp) {
		return kvp.divide(HUNDRED, MC);
	}
}
