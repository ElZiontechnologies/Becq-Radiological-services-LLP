package com.becq.qamanager.staff;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.scheduler.StaffGateway;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * SC-24. The Scheduler's link to Staff Management: when an engineer is assigned to a visit, the engineer's staff record
 * gets a QA visit task due on the visit date. The task moves with the visit, goes when the visit is cancelled, and its
 * status (which the engineer sets in My work) shows as the visit's work status. An engineer without a staff record gets
 * no task. Runs inside the Scheduler's transaction.
 */
@Component
public class VisitTaskGateway implements StaffGateway {

	private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH);
	/** Steps written by the Scheduler, not by a person in Staff Management. */
	private static final String BY = "Scheduler";

	private final JdbcClient jdbc;

	public VisitTaskGateway(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	@Override
	public String upsertVisitTask(VisitTask task) {
		Optional<Long> staffId = staffOf(task.engineerUserId());
		Optional<Map<String, Object>> existing = jdbc.sql("SELECT id, assignee_id FROM work_task WHERE visit_id = :visit")
			.param("visit", task.visitId())
			.query((rs, n) -> Map.<String, Object>of("id", rs.getLong("id"), "assignee", rs.getLong("assignee_id")))
			.optional();
		if (staffId.isEmpty()) {
			// The new engineer has no staff record: an earlier engineer's open task goes, so nobody works a visit not theirs.
			existing.ifPresent((t) -> removeOpen((long) t.get("id")));
			return null;
		}
		if (existing.isPresent()) {
			long id = (long) existing.get().get("id");
			boolean reassigned = (long) existing.get().get("assignee") != staffId.get();
			// The status is the engineer's own and is left alone.
			jdbc.sql("UPDATE work_task SET assignee_id = :staff, due_date = :date, updated_at = now() WHERE id = :id")
				.param("staff", staffId.get())
				.param("date", task.visitDate())
				.param("id", id)
				.update();
			if (reassigned) {
				event(id, "ASSIGNED");
			}
			return String.valueOf(id);
		}
		Map<String, Object> request = jdbc.sql("""
				SELECT r.client_id AS "clientId", c.name AS "clientName", r.priority
				FROM service_request r JOIN client c ON c.id = r.client_id WHERE r.id = :id""")
			.param("id", task.requestId())
			.query((rs, n) -> Map.<String, Object>of("clientId", rs.getLong("clientId"), "clientName",
					rs.getString("clientName"), "priority", rs.getString("priority")))
			.single();
		String title = "QA visit · " + task.requestNo() + " · " + request.get("clientName");
		long id = jdbc.sql("""
				INSERT INTO work_task (title, type, priority, client_id, request_id, assignee_id, due_date, visit_id)
				VALUES (:title, 'QA_VISIT', :priority, :client, :request, :staff, :date, :visit)
				RETURNING id""")
			.param("title", title.length() > 200 ? title.substring(0, 200) : title)
			.param("priority", "URGENT".equals(request.get("priority")) ? "URGENT" : "NORMAL")
			.param("client", request.get("clientId"))
			.param("request", task.requestId())
			.param("staff", staffId.get())
			.param("date", task.visitDate())
			.param("visit", task.visitId())
			.query(Long.class)
			.single();
		event(id, "ASSIGNED");
		return String.valueOf(id);
	}

	/** The visit was called off: its task goes unless it was already completed, which stays as the record. */
	@Override
	public void cancelVisitTask(long visitId) {
		jdbc.sql("SELECT id FROM work_task WHERE visit_id = :visit")
			.param("visit", visitId)
			.query(Long.class)
			.optional()
			.ifPresent(this::removeOpen);
	}

	@Override
	public List<String> certificateWarnings(long engineerUserId, LocalDate visitDate) {
		List<String> warnings = new ArrayList<>();
		jdbc.sql("SELECT rso_valid_until, tld_next_exchange FROM staff WHERE user_id = :user")
			.param("user", engineerUserId)
			.query((rs, n) -> {
				LocalDate rso = rs.getObject("rso_valid_until", LocalDate.class);
				LocalDate tld = rs.getObject("tld_next_exchange", LocalDate.class);
				if (rso != null && rso.isBefore(visitDate)) {
					warnings.add("RSO certificate expired on " + DAY.format(rso));
				}
				if (tld != null && tld.isBefore(visitDate)) {
					warnings.add("TLD badge exchange was due on " + DAY.format(tld));
				}
				return true;
			})
			.optional();
		return warnings;
	}

	@Override
	public Map<Long, String> workStatuses(Collection<Long> visitIds) {
		Map<Long, String> found = new HashMap<>();
		if (visitIds.isEmpty()) {
			return found;
		}
		jdbc.sql("SELECT visit_id, status FROM work_task WHERE visit_id IN (:visits)")
			.param("visits", visitIds)
			.query((rs, n) -> found.put(rs.getLong("visit_id"), switch (rs.getString("status")) {
				case "IN_PROGRESS" -> "IN_PROGRESS";
				case "DONE" -> "COMPLETED";
				default -> "NOT_STARTED";
			}))
			.list();
		return found;
	}

	private Optional<Long> staffOf(long userId) {
		return jdbc.sql("SELECT id FROM staff WHERE user_id = :user AND active")
			.param("user", userId)
			.query(Long.class)
			.optional();
	}

	private void removeOpen(long taskId) {
		jdbc.sql("DELETE FROM work_task WHERE id = :id AND status <> 'DONE'").param("id", taskId).update();
	}

	private void event(long taskId, String kind) {
		jdbc.sql("INSERT INTO work_task_event (task_id, kind, user_name) VALUES (:task, :kind, :by)")
			.param("task", taskId)
			.param("kind", kind)
			.param("by", BY)
			.update();
	}
}
