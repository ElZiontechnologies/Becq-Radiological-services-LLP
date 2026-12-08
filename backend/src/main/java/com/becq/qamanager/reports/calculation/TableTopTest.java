package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;

/** Fluoroscopy exposure rate at the table top. */
public record TableTopTest() implements QaTest<TableTopTest.Readings> {

	public static final String WITH_AEC = "With AEC";
	public static final String WITHOUT_AEC = "Without AEC";

	/** {@code dist}: focus to table top (cm); {@code rate}: cGy/min; {@code aec}: {@link #WITH_AEC} or {@link #WITHOUT_AEC}. */
	public record Readings(String dist, String kvp, String ma, String rate, String aec, String na)
			implements QaTest.ReadingSet {
	}

	@Override public String key() { return "tabletop"; }
	@Override public String title() { return "Exposure Rate at Table Top"; }
	@Override public String tolerance() { return "≤ 5 cGy/min without AEC · ≤ 10 cGy/min with AEC · focus to table top ≥ 30 cm"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("", "", "", "", WITHOUT_AEC, null);
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp and " + orDash(r.ma()) + " mA";
		BigDecimal rate = parse(r.rate());
		if (rate == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		boolean aec = WITH_AEC.equals(r.aec());
		BigDecimal distance = parse(r.dist());
		boolean pass = le(rate, of(aec ? "10" : "5")) && (distance == null || ge(distance, of("30")));
		String measured = fmt(rate, 3) + " cGy/min (" + (aec ? WITH_AEC : WITHOUT_AEC) + ")";
		return List.of(TestResult.of(title(), pass, measured, tolerance(), spec));
	}
}
