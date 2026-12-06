package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.IntStream;

/**
 * Linearity of the loading stations: output per unit (mA, mAs or second) should stay constant.
 * CoL = (X<sub>max</sub> − X<sub>min</sub>) ÷ (X<sub>max</sub> + X<sub>min</sub>) over every complete row.
 *
 * @param unit        what is varied: "mA", "mAs" or "Timer"
 * @param kvp         default kVp
 * @param readingUnit unit of the dose readings, for column headings
 */
public record LinearityTest(String unit, String kvp, String readingUnit) implements QaTest<LinearityTest.Readings> {

	public static final String TIMER = "Timer";
	static final int ROWS = 4;
	static final int READINGS = 3;
	private static final BigDecimal LIMIT = of("0.1");

	public LinearityTest(String unit) {
		this(unit, "60", "mGy");
	}

	/** {@code time}: the fixed time (or mA for the timer test) used for every row. */
	public record Readings(String ffd, String kvp, String time, List<Row> rows, String na) implements QaTest.ReadingSet {
		public Readings {
			rows = rows == null ? List.of() : rows;
		}
	}

	/** {@code x}: the station applied; {@code r}: dose readings. */
	public record Row(String x, List<String> r) {
		public Row {
			r = r == null ? List.of() : r;
		}

		/** Average reading and output per unit, or {@code null} until the row is complete. */
		BigDecimal[] output() {
			BigDecimal station = parse(x);
			List<BigDecimal> readings = values(r);
			if (!usable(station) || readings.isEmpty()) {
				return null;
			}
			BigDecimal avg = mean(readings);
			return new BigDecimal[] { avg, avg.divide(station, MC) };
		}
	}

	@Override public String key() { return "linearity"; }
	@Override public String tolerance() { return "Coefficient of linearity (CoL) < 0.1"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public String title() {
		return TIMER.equals(unit) ? "Timer Linearity" : "Linearity of " + unit + " Stations";
	}

	@Override
	public Readings defaults() {
		List<Row> rows = IntStream.range(0, ROWS)
			.mapToObj(i -> new Row("", IntStream.range(0, READINGS).mapToObj(k -> "").toList()))
			.toList();
		return new Readings("100", kvp, "", rows, null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		Map<String, String> out = new HashMap<>();
		for (int i = 0; i < r.rows().size(); i++) {
			BigDecimal[] output = r.rows().get(i).output();
			out.put("m" + i, output == null ? DASH : fmt(output[0], 4));
			out.put("q" + i, output == null ? DASH : fmt(output[1], 5));
		}
		out.put("col", fmt(col(r), 4));
		return out;
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		String spec = "Measurement at " + orDash(r.kvp()) + " kVp";
		if (perUnit(r).size() < 2) {
			return List.of(TestResult.pending(title(), tolerance(), spec));
		}
		BigDecimal col = col(r);
		return List.of(TestResult.of(title(), col != null && lt(col, LIMIT), "CoL " + fmt(col, 4), tolerance(), spec));
	}

	/** {@code null} with fewer than two complete rows, or when every output is zero. */
	private static BigDecimal col(Readings r) {
		List<BigDecimal> q = perUnit(r);
		if (q.size() < 2) {
			return null;
		}
		return div(max(q).subtract(min(q)), max(q).add(min(q)));
	}

	private static List<BigDecimal> perUnit(Readings r) {
		return r.rows().stream().map(Row::output).filter(Objects::nonNull).map(o -> o[1]).toList();
	}
}
