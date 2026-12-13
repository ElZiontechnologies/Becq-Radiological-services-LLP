package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.scheduler.BookingForm;
import com.becq.qamanager.scheduler.CancelForm;
import com.becq.qamanager.scheduler.EngineerForm;
import com.becq.qamanager.scheduler.SchedulerService;
import com.becq.qamanager.scheduler.VisitForm;
import com.becq.qamanager.staff.WorkService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;

/**
 * SC-24: assigning an engineer in the Scheduler gives the engineer a QA visit task in Staff Management, which moves
 * with the visit, goes when it is cancelled, and whose status shows as the visit's work status.
 */
class VisitTaskGatewayTest extends CrmIntegrationTest {

	private static final LocalDate DAY = TODAY.plusDays(11);

	@Autowired
	SchedulerService scheduler;

	@Autowired
	WorkService work;

	long request;
	long visit;

	@BeforeEach
	void data() {
		long client = client("KG Hospital");
		request = request(client, machine(client, "CF-1", "2024-11-01"));
		visit = (long) scheduler.book(new BookingForm(request, null, null, null, null, null, DAY), accounts).get("id");
	}

	private long staffFor(long userId, LocalDate rsoValidUntil) {
		return jdbc.sql("INSERT INTO staff (name, user_id, rso_valid_until) VALUES ('Engineer', :user, :rso) RETURNING id")
			.param("user", userId)
			.param("rso", rsoValidUntil)
			.query(Long.class)
			.single();
	}

	private List<Map<String, Object>> tasks() {
		return jdbc.sql("""
				SELECT id, type, status, assignee_id AS "assignee", due_date AS "due", visit_id AS "visit", title
				FROM work_task ORDER BY id""")
			.query((rs, n) -> Map.<String, Object>of("id", rs.getLong("id"), "type", rs.getString("type"),
					"status", rs.getString("status"), "assignee", rs.getLong("assignee"),
					"due", rs.getObject("due", LocalDate.class), "visit", rs.getLong("visit"), "title", rs.getString("title")))
			.list();
	}

	private Object workStatus() {
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> rows = (List<Map<String, Object>>) scheduler.all(null, admin).get("items");
		return rows.getFirst().get("workStatus");
	}

	@Test
	void assigningGivesTheEngineerATaskThatMovesWithTheVisit() {
		long staff = staffFor(engineer.id(), null);
		assertThat(scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin))
			.containsEntry("taskCreated", true);
		assertThat(tasks()).singleElement().satisfies(t -> assertThat(t).containsEntry("type", "QA_VISIT")
			.containsEntry("status", "OPEN").containsEntry("assignee", staff).containsEntry("due", DAY)
			.containsEntry("visit", visit));
		assertThat((String) tasks().getFirst().get("title")).contains("KG Hospital");
		assertThat(workStatus()).isEqualTo("NOT_STARTED");

		// The office moves the visit: the same task moves, no second one.
		scheduler.change(visit, new VisitForm(DAY.plusDays(2), 2, "Client asked", null), accounts);
		assertThat(tasks()).singleElement().satisfies(t -> assertThat(t).containsEntry("due", DAY.plusDays(2)));

		// The engineer starts the work in My work: the Scheduler shows it.
		work.start((long) tasks().getFirst().get("id"), engineer);
		assertThat(workStatus()).isEqualTo("IN_PROGRESS");
		assertThat(jdbc.sql("SELECT staff_task_ref FROM visit WHERE id = :id").param("id", visit).query(String.class).single())
			.isEqualTo(String.valueOf(tasks().getFirst().get("id")));
	}

	@Test
	void cancellingTheVisitRemovesItsOpenTask() {
		staffFor(engineer.id(), null);
		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin);
		assertThat(tasks()).hasSize(1);
		scheduler.cancel(visit, new CancelForm(2, "Hospital postponed the QA"), accounts);
		assertThat(tasks()).isEmpty();
	}

	@Test
	void cancellingTheServiceRequestTakesTheTaskOutOfMyWork() {
		staffFor(engineer.id(), null);
		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin);
		long task = (long) tasks().getFirst().get("id");
		assertThat((List<?>) work.mine(engineer).get("items")).hasSize(1);
		assertThat(work.newWorkCount(engineer)).isEqualTo(1);

		requests.cancel(request, "Client closed the clinic", admin);
		assertThat((List<?>) work.mine(engineer).get("items")).isEmpty();
		assertThat((List<?>) work.mine(engineer).get("visits")).isEmpty();
		assertThat(work.newWorkCount(engineer)).isZero();
		assertThat(work.list(admin, null, null)).isEmpty();
		assertThat(refused(() -> work.start(task, engineer)).getMessage()).contains("cancelled");
		assertThat(workStatus()).isEqualTo("NOT_STARTED");
	}

	@Test
	void aSchedulerTaskIsChangedOnlyFromTheScheduler() {
		long staff = staffFor(engineer.id(), null);
		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin);
		long task = (long) tasks().getFirst().get("id");

		// Deleting it from Staff would leave the visit pointing at a task that no longer exists.
		assertThat(refused(() -> work.delete(task, admin)).getMessage()).contains("Scheduler");
		assertThat(tasks()).hasSize(1);

		// Its engineer and date follow the visit; the rest can be edited.
		long other = staffFor(secondUser(), null);
		long client = (long) jdbc.sql("SELECT client_id FROM work_task WHERE id = :id").param("id", task).query(Long.class).single();
		assertThat(refused(() -> work.update(task, new WorkService.TaskForm("QA visit", "QA_VISIT", "NORMAL", client, request,
				other, DAY, ""), admin)).getMessage()).contains("Scheduler");
		assertThat(refused(() -> work.update(task, new WorkService.TaskForm("QA visit", "QA_VISIT", "NORMAL", client, request,
				staff, DAY.plusDays(1), ""), admin)).getMessage()).contains("Scheduler");
		work.update(task, new WorkService.TaskForm("QA visit, bring the phantom", "QA_VISIT", "HIGH", client, request, staff,
				DAY, "Call first"), admin);
		assertThat((String) tasks().getFirst().get("title")).isEqualTo("QA visit, bring the phantom");
	}

	private long secondUser() {
		jdbc.sql("UPDATE app_user SET role = 'ENGINEER' WHERE id = :id").param("id", viewer.id()).update();
		return viewer.id();
	}

	@Test
	void anEngineerWithoutAStaffRecordGetsNoTask() {
		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin);
		assertThat(tasks()).isEmpty();
		assertThat(workStatus()).isNull();
	}

	@Test
	void anExpiredRsoCertificateWarnsUntilAccepted() {
		staffFor(engineer.id(), DAY.minusDays(1));
		var refusal = refused(() -> scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, null), admin));
		assertThat(refusal.field()).isEqualTo("acknowledge");
		assertThat(refusal.getMessage()).contains("RSO certificate expired on 9 Dec 2026");
		assertThat(tasks()).isEmpty();

		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), 1, null, true), admin);
		assertThat(tasks()).hasSize(1);
	}
}
