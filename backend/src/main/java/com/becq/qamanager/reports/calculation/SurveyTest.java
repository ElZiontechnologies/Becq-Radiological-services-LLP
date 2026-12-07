package com.becq.qamanager.reports.calculation;

import static com.becq.qamanager.reports.calculation.Num.*;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Radiation protection survey around the installation. Weekly level = workload × max mR/h ÷ (60 × mA used),
 * limited to 40 mR/week where radiation workers are and 2 mR/week for members of the public.
 *
 * @param workload  default workload, mA·min per week
 * @param locations default survey locations
 */
public record SurveyTest(int workload, List<Location> locations) implements QaTest<SurveyTest.Readings> {

	public static final String WORKER = "worker";
	public static final String PUBLIC = "public";
	static final int MAX_LOCATIONS = 30;
	private static final BigDecimal WORKER_LIMIT = of("40");
	private static final BigDecimal PUBLIC_LIMIT = of("2");

	public record Location(String name, String category) {
	}

	public static final List<Location> STANDARD = List.of(
			new Location("Control Console (Operator Position)", WORKER),
			new Location("Outside patient entrance door", PUBLIC),
			new Location("Behind windows (if applicable)", PUBLIC),
			new Location("Patient waiting area", PUBLIC));

	public static final List<Location> RADIOGRAPHY = concat(STANDARD, List.of(
			new Location("Service door", PUBLIC),
			new Location("Wall A", PUBLIC),
			new Location("Wall B", PUBLIC),
			new Location("Wall C", PUBLIC)));

	public static final List<Location> CATH_LAB = concat(RADIOGRAPHY, List.of(new Location("Wall D", PUBLIC)));

	public static final List<Location> BMD = List.of(
			new Location("Control Console (Operator Position)", WORKER),
			new Location("Outside patient entrance door", PUBLIC),
			new Location("Service door", PUBLIC),
			new Location("Patient waiting area", PUBLIC));

	/** {@code valid}: "Yes"/"No", the survey meter's calibration is valid; {@code meter}: make and type. */
	public record Readings(String valid, String meter, String ma, String kvp, String time, String workload,
			List<Row> rows, String na) implements QaTest.ReadingSet {
		public Readings {
			rows = rows == null ? List.of() : rows.stream().limit(MAX_LOCATIONS).toList();
		}
	}

	/** {@code n}: location; {@code c}: {@link #WORKER} or {@link #PUBLIC}; {@code v}: max mR/h. */
	public record Row(String n, String c, String v) {
		boolean worker() {
			return WORKER.equals(c);
		}
	}

	@Override public String key() { return "survey"; }
	@Override public String title() { return "Radiation Protection Survey"; }
	@Override public String tolerance() { return "Radiation worker: 20 mSv/year (40 mR/week) · Member of public: 1 mSv/year (2 mR/week)"; }
	@Override public Class<Readings> readingsType() { return Readings.class; }

	@Override
	public Readings defaults() {
		List<Row> rows = locations.stream().map(l -> new Row(l.name(), l.category(), "")).toList();
		return new Readings("Yes", "", "", "", "", String.valueOf(workload), rows, null);
	}

	@Override
	public Map<String, String> calcs(Readings r) {
		Map<String, String> out = new HashMap<>();
		for (int i = 0; i < r.rows().size(); i++) {
			out.put("w" + i, fmt(weekly(r, r.rows().get(i)), 3));
		}
		return out;
	}

	@Override
	public List<TestResult> evaluate(Readings r) {
		List<Row> measured = r.rows().stream().filter(row -> weekly(r, row) != null).toList();
		if (measured.isEmpty()) {
			return List.of(TestResult.pending(title(), tolerance(), ""));
		}
		List<BigDecimal> worker = measured.stream().filter(Row::worker).map(row -> weekly(r, row)).toList();
		List<BigDecimal> members = measured.stream().filter(row -> !row.worker()).map(row -> weekly(r, row)).toList();
		boolean meterInvalid = "No".equals(r.valid());
		boolean pass = worker.stream().allMatch(w -> le(w, WORKER_LIMIT))
				&& members.stream().allMatch(w -> le(w, PUBLIC_LIMIT))
				&& !meterInvalid;

		List<String> parts = new ArrayList<>();
		if (!worker.isEmpty()) {
			parts.add("Worker max " + fmt(max(worker), 3) + " mR/week");
		}
		if (!members.isEmpty()) {
			parts.add("Public max " + fmt(max(members), 3) + " mR/week");
		}
		if (meterInvalid) {
			parts.add("survey meter calibration not valid");
		}
		String spec = orDash(r.kvp()) + " kVp, " + orDash(r.ma()) + " mA, " + orDash(r.workload()) + " mA·min/week";
		return List.of(TestResult.of(title(), pass, String.join(" · ", parts), tolerance(), spec));
	}

	/** Weekly level at a location, or {@code null} until the reading and settings are entered. */
	private static BigDecimal weekly(Readings r, Row row) {
		BigDecimal level = parse(row.v());
		BigDecimal current = parse(r.ma());
		BigDecimal load = parse(r.workload());
		if (level == null || !usable(current) || !usable(load)) {
			return null;
		}
		return load.multiply(level).divide(SIXTY.multiply(current), MC);
	}

	private static List<Location> concat(List<Location> a, List<Location> b) {
		List<Location> all = new ArrayList<>(a);
		all.addAll(b);
		return List.copyOf(all);
	}
}
