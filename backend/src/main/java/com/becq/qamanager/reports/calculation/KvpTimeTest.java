package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

/**
 * Accuracy of operating potential (kVp) and irradiation time, measured at up to three mA stations.
 *
 * @param kvpTolerance      allowed kVp deviation
 * @param stations          default mA station labels for the three column groups
 * @param kvps              default applied kVp per row
 * @param timeNotApplicable the unit has no settable time, so the time test starts as not applicable
 */
public record KvpTimeTest(BigDecimal kvpTolerance, List<String> stations, List<String> kvps, boolean timeNotApplicable)
		implements QaTest<KvpTimeTest.Readings> {

	public static final String MEASURED = "Measured";
	static final int ROWS = 5;
	static final int STATIONS = 3;
	private static final String KVP_NAME = "Accuracy of Operating Potential";
	private static final String TIME_NAME = "Accuracy of Irradiation Time";
	private static final String TIME_TOLERANCE = "Error ≤ ± 10 %";
	private static final BigDecimal TIME_LIMIT_PCT = of("10");

	public KvpTimeTest(int kvpTolerance) {
		this(BigDecimal.valueOf(kvpTolerance), List.of(), List.of(), false);
	}

	/** {@code timeApplies} is {@link #MEASURED} or the reason the time was not measured. */
	public record Readings(String ffd, String timeApplies, List<String> st, List<Row> rows, String na)
			implements QaTest.ReadingSet {
		public Readings {
			st = st == null ? List.of() : st;
			rows = rows == null ? List.of() : rows;
		}
	}

	/** Set kVp and time, and the readings at each mA station. */
	public record Row(String kvp, String time, List<Measurement> m) {
		public Row {
			m = m == null ? List.of() : m;
		}

		List<BigDecimal> kvReadings() {
			return values(m.stream().map(Measurement::kv).toList());
		}

		List<BigDecimal> timeReadings() {
			return values(m.stream().map(Measurement::t).toList());
		}
	}

	public record Measurement(String kv, String t) {
	}

	@Override public String key() { return "kvptime"; }
	@Override public String title() { return "Accuracy of Operating Potential & Irradiation Time"; }
	@Override public String tolerance() { return "± " + plain(kvpTolerance) + " kVp"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		List<String> st = IntStream.range(0, STATIONS).mapToObj(i -> orBlank(stations, i)).toList();
		List<Row> rows = IntStream.range(0, ROWS)
			.mapToObj(i -> new Row(orBlank(kvps, i), "",
					IntStream.range(0, STATIONS).mapToObj(s -> new Measurement("", "")).toList()))
			.toList();
		return new Readings("100", timeNotApplicable ? "Not applicable" : MEASURED, st, rows, null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		Map<String, String> out = new HashMap<>();
		for (int i = 0; i < r.rows().size(); i++) {
			Row row = r.rows().get(i);
			out.put("a" + i, fmt(mean(row.kvReadings()), 2));
			out.put("t" + i, fmt(mean(row.timeReadings()), 3));
		}
		return out;
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		return List.of(kvp(r), time(r));
	}

	private TestResult kvp(Readings r) {
		List<Row> rows = r.rows().stream()
			.filter(row -> parse(row.kvp()) != null && !row.kvReadings().isEmpty())
			.toList();
		if (rows.isEmpty()) {
			return TestResult.pending(KVP_NAME, tolerance(), "");
		}
		boolean pass = true;
		List<String> averages = new ArrayList<>();
		for (Row row : rows) {
			BigDecimal avg = mean(row.kvReadings());
			pass &= le(avg.subtract(parse(row.kvp())).abs(), kvpTolerance);
			averages.add(fmt(avg, 2));
		}
		String spec = String.join(", ", rows.stream().map(Row::kvp).map(String::trim).toList()) + " kVp";
		return TestResult.of(KVP_NAME, pass, String.join(", ", averages), tolerance(), spec);
	}

	private TestResult time(Readings r) {
		if (r.timeApplies() != null && !r.timeApplies().isBlank() && !MEASURED.equals(r.timeApplies())) {
			return new TestResult(TIME_NAME, TestStatus.NA, r.timeApplies(), TIME_TOLERANCE, DASH);
		}
		List<Row> rows = r.rows().stream()
			.filter(row -> usable(parse(row.time())) && !row.timeReadings().isEmpty())
			.toList();
		if (rows.isEmpty()) {
			return TestResult.pending(TIME_NAME, TIME_TOLERANCE, "");
		}
		boolean pass = true;
		BigDecimal maxError = BigDecimal.ZERO;
		List<String> averages = new ArrayList<>();
		for (Row row : rows) {
			BigDecimal set = parse(row.time());
			BigDecimal avg = mean(row.timeReadings());
			BigDecimal error = avg.subtract(set).divide(set, MC).multiply(HUNDRED).abs();
			pass &= le(error, TIME_LIMIT_PCT);
			maxError = maxError.max(error);
			averages.add(fmt(avg, 3));
		}
		String measured = String.join(", ", averages) + " s (max error " + fmt(maxError, 1) + "%)";
		String spec = String.join(", ", rows.stream().map(Row::time).map(String::trim).toList()) + " s";
		return TestResult.of(TIME_NAME, pass, measured, TIME_TOLERANCE, spec);
	}

	private static String orBlank(List<String> values, int index) {
		return index < values.size() ? values.get(index) : "";
	}
}
