package com.becq.qamanager.reports.calculation;

import java.util.List;
import java.util.Map;

/**
 * Results of a whole report.
 *
 * @param tests every section in printed order
 */
public record Evaluation(Overall overall, List<Section> tests) {

	/**
	 * One section of the report.
	 *
	 * @param results one summary row, or two for kVp and irradiation time
	 * @param calcs   intermediate values shown beside the readings, keyed by cell
	 */
	public record Section(String key, String title, String tolerance, boolean survey, List<TestResult> results,
			Map<String, String> calcs) {
	}
}
