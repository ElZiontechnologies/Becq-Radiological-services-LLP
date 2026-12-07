package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

/**
 * Consistency of radiation output: repeated exposures at the same setting, CoV = SD ÷ mean.
 *
 * @param readings    exposures per row
 * @param mas         default mAs per row
 * @param kvps        default kVp per row
 * @param readingUnit unit of the dose readings, for column headings
 */
public record ConsistencyTest(int readings, String mas, List<String> kvps, String readingUnit)
		implements QaTest<ConsistencyTest.Readings> {

	static final int ROWS = 4;
	private static final BigDecimal LIMIT = of("0.05");

	public ConsistencyTest(int readings) {
		this(readings, "", List.of(), "mGy");
	}

	public record Readings(String ffd, List<Row> rows, String na) implements QaTest.ReadingSet {
		public Readings {
			rows = rows == null ? List.of() : rows;
		}
	}

	public record Row(String kvp, String mas, List<String> r) {
		public Row {
			r = r == null ? List.of() : r;
		}

		/** Coefficient of variation, or {@code null} with fewer than two readings or a zero mean. */
		BigDecimal cov() {
			List<BigDecimal> values = values(r);
			return values.size() < 2 ? null : div(sampleSd(values), mean(values));
		}
	}

	@Override public String key() { return "consistency"; }
	@Override public String title() { return "Consistency of Radiation Output"; }
	@Override public String tolerance() { return "Coefficient of variation (CoV) < 0.05"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		List<Row> rows = IntStream.range(0, ROWS)
			.mapToObj(i -> new Row(i < kvps.size() ? kvps.get(i) : "", mas,
					IntStream.range(0, readings).mapToObj(k -> "").toList()))
			.toList();
		return new Readings("100", rows, null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		Map<String, String> out = new HashMap<>();
		for (int i = 0; i < r.rows().size(); i++) {
			Row row = r.rows().get(i);
			out.put("m" + i, fmt(mean(values(row.r())), 4));
			out.put("v" + i, fmt(row.cov(), 4));
		}
		return out;
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		List<Row> rows = r.rows().stream().filter(row -> values(row.r()).size() > 1).toList();
		if (rows.isEmpty()) {
			return List.of(TestResult.pending(title(), tolerance(), ""));
		}
		boolean pass = true;
		List<String> covs = new ArrayList<>();
		for (Row row : rows) {
			BigDecimal cov = row.cov();
			pass &= cov != null && lt(cov, LIMIT);
			covs.add(fmt(cov, 4));
		}
		String spec = String.join(", ", rows.stream().map(row -> orDash(row.kvp())).toList()) + " kVp";
		return List.of(TestResult.of(title(), pass, String.join(", ", covs), tolerance(), spec));
	}
}
