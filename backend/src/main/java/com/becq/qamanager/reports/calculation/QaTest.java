package com.becq.qamanager.reports.calculation;

import java.util.List;
import java.util.Map;

/**
 * One section of a QA report. An implementation is a record whose components are the options a
 * modality sets (for example the kVp tolerance), with a nested {@code Readings} record for what the
 * engineer types. Readings are kept as text exactly as typed; empty cells mean "not entered".
 */
public interface QaTest<R extends QaTest.ReadingSet> {

	interface ReadingSet {
		/** Why the test was not done ("Not applicable", "Not feasible in this machine"), or blank. */
		String na();
	}

	/** Stable key used in the stored readings JSON. */
	String key();

	String title();

	String tolerance();

	Class<R> readingsType();

	/** Readings for a new report, with the usual settings filled in. */
	R defaults();

	List<TestResult> evaluate(R readings);

	/** Intermediate values shown beside the readings, already formatted, keyed by cell. */
	default Map<String, String> calcs(R readings) {
		return Map.of();
	}
}
