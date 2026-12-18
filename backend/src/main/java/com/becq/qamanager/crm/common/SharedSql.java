package com.becq.qamanager.crm.common;

/**
 * SQL rules used by more than one CRM query. Each is written once, so every page counts the same way.
 * Parameters come from {@link QaDates#bind}; aliases are e = equipment, c = client, r = service_request.
 */
public final class SharedSql {

	/** Requests that are not finished, e.g. "r.status IN " + OPEN_STATUSES. */
	public static final String OPEN_STATUSES = """
			('NEW', 'SCHEDULED', 'IN_PROGRESS')
			""";

	/** Items still to be done; a finished item no longer holds its machine. */
	public static final String UNFINISHED_ITEM = """
			i.item_status NOT IN ('REPORT_ISSUED', 'NOT_TESTED')
			""";

	/** Waiting too long in NEW, the planned visit did not happen, or work started and then nothing happened for 14 days. */
	public static final String STUCK = """
			COALESCE((r.status = 'NEW' AND r.request_date < :stuckBefore)
			  OR (r.status = 'SCHEDULED' AND r.visit_date < :today)
			  OR (r.status = 'IN_PROGRESS' AND r.updated_at < :inProgressBefore), FALSE)
			""";

	/** Machines BECQ still visits. */
	public static final String VISITED = """
			e.status <> 'DECOMMISSIONED' AND c.active
			""";

	/** The machine's newest QA report failed: no test passed since. */
	public static final String FAILED = """
			EXISTS (SELECT 1 FROM service_request_item f
			        WHERE f.equipment_id = e.id AND f.service_type = 'QA_TEST' AND f.item_status = 'REPORT_ISSUED'
			          AND f.qa_result = 'FAIL' AND (e.last_qa_date IS NULL OR f.test_date > e.last_qa_date))
			""";

	/** Machines per QA state, as four select columns; a failed machine counts as failed only. */
	public static final String DUE_COUNTS = "count(*) FILTER (WHERE e.next_due_date < :today AND NOT " + FAILED + """
			) AS "overdue",
			count(*) FILTER (WHERE e.next_due_date BETWEEN :today AND :soon AND NOT
			""" + FAILED + """
			) AS "dueSoon",
			count(*) FILTER (WHERE e.next_due_date IS NULL AND NOT
			""" + FAILED + ") AS \"noQa\", count(*) FILTER (WHERE " + FAILED + ") AS \"failed\"\n";

	private SharedSql() {
	}
}
