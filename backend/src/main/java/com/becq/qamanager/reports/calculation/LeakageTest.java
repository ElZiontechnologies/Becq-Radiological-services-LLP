package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * Radiation leakage from the tube housing (and collimator): highest reading scaled to one hour of the
 * rated workload, leakage = workload × max mR/h ÷ (60 × current used).
 *
 * @param workload    default workload, mA·min per hour
 * @param limitMgy    leakage limit in mGy in one hour (1 mGy = 114 mR)
 * @param collimator  also measure around the collimator
 * @param at5cm       measured 5 cm from the housing (mammography) instead of 1 m from the focus
 * @param currentUnit "mA" or "mAs", what the current reading is in
 */
public record LeakageTest(int workload, BigDecimal limitMgy, boolean collimator, boolean at5cm, String currentUnit)
		implements QaTest<LeakageTest.Readings> {

	static final int SIDES = 5;
	private static final BigDecimal MR_PER_MGY = of("114");

	public LeakageTest(int workload, String limitMgy, boolean collimator) {
		this(workload, of(limitMgy), collimator, false, "mA");
	}

	/** {@code tube}/{@code coll}: left, right, front, back and top readings in mR/h. */
	public record Readings(String ffd, String kvp, String ma, String time, String workload, List<String> tube,
			List<String> coll, String na) implements QaTest.ReadingSet {
		public Readings {
			tube = tube == null ? List.of() : tube;
			coll = coll == null ? List.of() : coll;
		}
	}

	@Override public String key() { return "leakage"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public String title() {
		return collimator ? "Radiation Leakage from Tube Housing and Collimator" : "Radiation Leakage from Tube Housing";
	}

	@Override
	public String tolerance() {
		return "Leakage < " + plain(limitMgy) + " mGy (" + fmt(limitMr(), 1) + " mR) in one hour"
				+ (at5cm ? " at 5 cm from the tube housing" : " at 1 m from the focus");
	}

	@Override
	public Readings defaults() {
		List<String> blank = java.util.Collections.nCopies(SIDES, "");
		return new Readings("100", "", "", "", String.valueOf(workload), blank, blank, null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		BigDecimal[] tube = leakage(r, r.tube());
		BigDecimal[] coll = leakage(r, r.coll());
		return Map.of(
				"mt", tube == null ? DASH : fmt(tube[0], 3), "lt", tube == null ? DASH : fmt(tube[1], 3),
				"mc", coll == null ? DASH : fmt(coll[0], 3), "lc", coll == null ? DASH : fmt(coll[1], 3));
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp and " + orDash(r.ma()) + " " + currentUnit;
		BigDecimal[] tube = leakage(r, r.tube());
		BigDecimal[] coll = collimator ? leakage(r, r.coll()) : null;
		if (tube == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		boolean pass = lt(tube[1], limitMr()) && (coll == null || lt(coll[1], limitMr()));
		String measured = "Tube " + fmt(tube[1], 3) + " mR in 1 h"
				+ (coll == null ? "" : " · Collimator " + fmt(coll[1], 3) + " mR in 1 h");
		return List.of(TestResult.of(title(), pass, measured, tolerance(), spec));
	}

	private BigDecimal limitMr() {
		return limitMgy.multiply(MR_PER_MGY);
	}

	/** Highest reading and the leakage in one hour, or {@code null} until the inputs are complete. */
	private static BigDecimal[] leakage(Readings r, List<String> sides) {
		List<BigDecimal> values = values(sides);
		BigDecimal current = parse(r.ma());
		BigDecimal load = parse(r.workload());
		if (values.isEmpty() || !usable(current) || !usable(load)) {
			return null;
		}
		BigDecimal highest = max(values);
		return new BigDecimal[] { highest, load.multiply(highest).divide(SIXTY.multiply(current), MC) };
	}
}
