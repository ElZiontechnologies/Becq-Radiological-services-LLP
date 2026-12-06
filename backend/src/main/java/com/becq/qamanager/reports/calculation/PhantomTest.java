package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.List;

/** Mammography phantom: objects visible in the image. */
public record PhantomTest() implements QaTest<PhantomTest.Readings> {

	public record Readings(String kvp, String mas, String fib, String cal, String mass, String na)
			implements QaTest.ReadingSet {
	}

	@Override public String key() { return "phantom"; }
	@Override public String title() { return "Performance of Imaging Phantom"; }
	@Override public String tolerance() { return "At least 4 fibres, 3 microcalcifications and 3 masses clearly visible"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		return new Readings("30", "100", "", "", "", null);
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = orDash(r.kvp()) + " kVp, " + orDash(r.mas()) + " mAs";
		BigDecimal fibres = parse(r.fib());
		BigDecimal calcifications = parse(r.cal());
		BigDecimal masses = parse(r.mass());
		if (fibres == null || calcifications == null || masses == null) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		boolean pass = ge(fibres, of("4")) && ge(calcifications, of("3")) && ge(masses, of("3"));
		String measured = plain(fibres) + " fibres · " + plain(calcifications) + " microcalcifications · "
				+ plain(masses) + " masses";
		return List.of(TestResult.of(title(), pass, measured, tolerance(), spec));
	}
}
