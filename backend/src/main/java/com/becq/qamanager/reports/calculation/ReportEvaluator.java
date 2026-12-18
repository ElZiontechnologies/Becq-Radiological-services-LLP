package com.becq.qamanager.reports.calculation;

import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Turns stored or submitted readings into results. Readings are a JSON object keyed by
 * {@link QaTest#key()}; a missing section is filled with that test's defaults.
 */
@Component
public class ReportEvaluator {

	private final JsonMapper mapper;

	public ReportEvaluator(JsonMapper mapper) {
		this.mapper = mapper;
	}

	/** Readings for a new report of this modality. */
	public ObjectNode defaults(Modality modality) {
		ObjectNode readings = mapper.createObjectNode();
		modality.tests().forEach(test -> readings.set(test.key(), mapper.valueToTree(test.defaults())));
		return readings;
	}

	/**
	 * The readings in their canonical shape: only this modality's sections, only known fields.
	 *
	 * @throws InvalidReadingsException if a section is not in the expected shape
	 */
	public ObjectNode normalise(Modality modality, JsonNode readings) {
		ObjectNode out = mapper.createObjectNode();
		modality.tests().forEach(test -> out.set(test.key(), mapper.valueToTree(read(test, readings))));
		return out;
	}

	public Evaluation evaluate(Modality modality, JsonNode readings) {
		List<Evaluation.Section> sections = modality.tests().stream()
			.map(test -> section(test, readings))
			.toList();
		Overall overall = Overall.of(sections.stream()
			.flatMap(s -> s.results().stream())
			.map(TestResult::status)
			.toList());
		return new Evaluation(overall, sections);
	}

	/** Readings that cannot be right (see {@link ReadingLimits}), one message each, of the tests that were measured. */
	public List<String> invalid(Modality modality, JsonNode readings) {
		return modality.tests().stream().flatMap(test -> invalid(read(test, readings)).stream()
			.map(problem -> test.title() + ": " + problem)).toList();
	}

	private List<String> invalid(QaTest.ReadingSet readings) {
		return readings.na() != null && !readings.na().isBlank() ? List.of()
				: ReadingLimits.problems(mapper.valueToTree(readings));
	}

	private <R extends QaTest.ReadingSet> Evaluation.Section section(QaTest<R> test, JsonNode all) {
		R readings = read(test, all);
		String reason = readings.na();
		if (reason != null && !reason.isBlank()) {
			List<TestResult> results = test.evaluate(test.defaults()).stream().map(r -> r.notApplicable(reason)).toList();
			return new Evaluation.Section(test.key(), test.title(), test.tolerance(), test instanceof SurveyTest, results, Map.of());
		}
		// An impossible reading is never rated.
		List<String> wrong = invalid(readings);
		if (!wrong.isEmpty()) {
			List<TestResult> results = test.evaluate(test.defaults()).stream()
				.map(r -> new TestResult(r.name(), TestStatus.PENDING, wrong.getFirst(), r.tolerance(), r.specified()))
				.toList();
			return new Evaluation.Section(test.key(), test.title(), test.tolerance(), test instanceof SurveyTest, results,
					Map.of());
		}
		return new Evaluation.Section(test.key(), test.title(), test.tolerance(), test instanceof SurveyTest,
				test.evaluate(readings), test.calcs(readings));
	}

	private <R extends QaTest.ReadingSet> R read(QaTest<R> test, JsonNode readings) {
		JsonNode node = readings == null ? null : readings.get(test.key());
		if (node == null || !node.isObject()) {
			return test.defaults();
		}
		try {
			return mapper.treeToValue(node, test.readingsType());
		}
		catch (JacksonException e) {
			throw new InvalidReadingsException(test.title());
		}
	}

	/** A section of the readings could not be read. */
	public static class InvalidReadingsException extends RuntimeException {
		public InvalidReadingsException(String section) {
			super("The readings for \"" + section + "\" could not be read");
		}
	}
}
