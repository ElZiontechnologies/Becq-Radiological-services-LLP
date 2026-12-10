package com.becq.qamanager.scheduler;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;

/**
 * What the Scheduler needs from Staff Management, which implements this as a bean. Until it does, visits are saved
 * without a task and no certificate is checked. Called inside the Scheduler's transaction: throw ApiException to
 * refuse the change, and nothing is saved.
 * <p>
 * Staff Management's assign screen calls SchedulerService.assignEngineer (or PUT /api/scheduler/visits/{id}/engineer);
 * the Scheduler then calls upsertVisitTask here. A visit's task is created when its engineer is assigned, and moved
 * when the office changes the date.
 */
public interface StaffGateway {

	record VisitTask(long visitId, long requestId, String requestNo, long engineerUserId, LocalDate visitDate) {
	}

	/**
	 * Creates the engineer's visit task, or updates the one this visit already has. Must never make a second task for
	 * the same visitId, and must leave the task's status alone. Returns the task's reference.
	 */
	String upsertVisitTask(VisitTask task);

	/** The office cancelled the visit: cancel its task, if it has one. Must do nothing when there is none. */
	void cancelVisitTask(long visitId);

	/** Plain sentences such as "RSO certificate expired on 1 Dec 2026"; empty when all is valid on that date. */
	List<String> certificateWarnings(long engineerUserId, LocalDate visitDate);

	/**
	 * The work status the engineer has set on each visit's task, for Scheduling History: one of NOT_STARTED,
	 * IN_PROGRESS, ON_HOLD or COMPLETED, keyed by visitId. A visit with no task is left out. Until Staff Management
	 * implements this, no status is known and the Scheduler shows "Not started" for every visit with an engineer.
	 */
	default Map<Long, String> workStatuses(Collection<Long> visitIds) {
		return Map.of();
	}
}
