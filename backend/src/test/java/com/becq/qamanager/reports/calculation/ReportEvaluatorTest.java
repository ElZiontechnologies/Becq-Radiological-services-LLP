package com.becq.qamanager.reports.calculation;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The Java engine must give exactly the results of the reference BECQ QA Manager HTML app.
 * {@code html-engine-results.json} was produced by running that app's own test functions in Node on
 * generated readings (in range, out of range, partly entered and marked not applicable) for every modality.
 *
 * <p>Three differences are expected and allowed, and nothing else:
 * <ul>
 * <li>Displayed numbers may differ by one in the last digit. The HTML rounds binary floating point
 * (62.425 is stored as 62.42499… and shows 62.42); this engine rounds the exact decimal (62.43).</li>
 * <li>This engine shows at most 3 decimals; the HTML shows 4 or 5 for linearity and consistency.</li>
 * <li>The HTML starts the survey result with " · " when there is no radiation worker location.</li>
 * </ul>
 */
class ReportEvaluatorTest {

	private static final JsonMapper MAPPER = JsonMapper.builder()
		.disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
		.build();
	private final ReportEvaluator evaluator = new ReportEvaluator(MAPPER);

	static Stream<Arguments> cases() throws Exception {
		try (InputStream in = ReportEvaluatorTest.class.getResourceAsStream("/reports/html-engine-results.json")) {
			JsonNode all = MAPPER.readTree(in);
			List<Arguments> cases = new ArrayList<>();
			for (int i = 0; i < all.size(); i++) {
				JsonNode c = all.get(i);
				cases.add(Arguments.of(c.get("modality").asString() + " " + c.get("mode").asString() + " #" + i, c));
			}
			return cases.stream();
		}
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("cases")
	void matchesTheHtmlEngine(String name, JsonNode expected) {
		Modality modality = Modality.valueOf(expected.get("modality").asString());
		JsonNode readings = expected.get("readings");

		Evaluation evaluation = evaluator.evaluate(modality, readings);

		List<String[]> actual = evaluation.tests().stream()
			.flatMap(section -> section.results().stream().map(r -> new String[] {
					section.key(), r.name(), r.status().name(), r.tolerance(), r.specified(), r.measured() }))
			.toList();
		JsonNode wanted = expected.get("results");
		assertThat(actual).as(name).hasSize(wanted.size());
		for (int i = 0; i < actual.size(); i++) {
			String[] a = actual.get(i);
			JsonNode w = wanted.get(i);
			assertThat(a).as("%s: result %d", name, i).startsWith(w.get("key").asString(), w.get("name").asString(),
					w.get("status").asString(), w.get("tolerance").asString(), w.get("specified").asString());
			assertSameDisplay(w.get("measured").asString().replaceFirst("^ · ", ""), a[5]);
		}

		JsonNode calcs = expected.get("calcs");
		for (Evaluation.Section section : evaluation.tests()) {
			JsonNode expectedCalcs = calcs.get(section.key());
			if (expectedCalcs != null) {
				expectedCalcs.properties().forEach(e -> assertThat(section.calcs().get(e.getKey()))
					.as("%s: %s %s", name, section.key(), e.getKey())
					.satisfies(actualCalc -> assertSameDisplay(e.getValue().asString(), actualCalc)));
			}
		}
	}

	private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?");

	/** Same text, and every number equal or one unit apart in its last printed digit. */
	private static void assertSameDisplay(String expected, String actual) {
		assertThat(NUMBER.matcher(actual).replaceAll("#")).isEqualTo(NUMBER.matcher(expected).replaceAll("#"));
		Matcher e = NUMBER.matcher(expected);
		Matcher a = NUMBER.matcher(actual);
		while (e.find() && a.find()) {
			BigDecimal want = new BigDecimal(e.group());
			want = want.setScale(Math.min(want.scale(), 3), RoundingMode.HALF_UP);
			BigDecimal got = new BigDecimal(a.group());
			assertThat(got.scale()).as(expected).isEqualTo(want.scale());
			assertThat(got.subtract(want).abs()).as("%s vs %s", expected, actual).isLessThanOrEqualTo(got.ulp());
		}
	}

	@Test
	void overallFailsOnAnyFailureAndIsIncompleteWhileReadingsAreMissing() {
		assertThat(Overall.of(List.of(TestStatus.PASS, TestStatus.NA))).isEqualTo(Overall.PASS);
		assertThat(Overall.of(List.of(TestStatus.PASS, TestStatus.PENDING))).isEqualTo(Overall.INCOMPLETE);
		assertThat(Overall.of(List.of(TestStatus.PENDING, TestStatus.FAIL))).isEqualTo(Overall.FAIL);
	}

	@Test
	void aReportWithNothingMeasuredDoesNotPass() {
		assertThat(Overall.of(List.of(TestStatus.NA, TestStatus.NA))).isEqualTo(Overall.INCOMPLETE);
		assertThat(Overall.of(List.of())).isEqualTo(Overall.INCOMPLETE);
	}

	@Test
	void newReportsStartIncompleteForEveryModality() {
		for (Modality modality : Modality.values()) {
			Evaluation evaluation = evaluator.evaluate(modality, evaluator.defaults(modality));
			assertThat(evaluation.overall()).as(modality.name()).isEqualTo(Overall.INCOMPLETE);
		}
	}

	@Test
	void normaliseKeepsOnlyTheModalitysSectionsAndKnownFields() {
		JsonNode input = MAPPER.readTree("""
				{"filtration": {"kvp": "70", "tf": "2.5", "extra": "dropped"}, "phantom": {"fib": "4"}}""");

		JsonNode normalised = evaluator.normalise(Modality.OPG, input);

		assertThat(normalised.propertyNames()).containsExactly("kvptime", "filtration", "linearity", "consistency",
				"leakage", "survey");
		assertThat(normalised.get("filtration").get("tf").asString()).isEqualTo("2.5");
		assertThat(normalised.get("filtration").has("extra")).isFalse();
	}
}
