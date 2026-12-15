package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.scheduler.BookingForm;
import com.becq.qamanager.scheduler.CancelForm;
import com.becq.qamanager.scheduler.EngineerForm;
import com.becq.qamanager.scheduler.RenewalPlanner;
import com.becq.qamanager.scheduler.SchedulerService;
import com.becq.qamanager.scheduler.StaffGateway;
import com.becq.qamanager.scheduler.VisitForm;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/**
 * SC-01, SC-02, SC-03, SC-05 and SC-07 against a real database, in BECQ's order of work: the office books the date,
 * Staff Management assigns the engineer. Staff Management is a recording stand-in.
 */
@Import(SchedulerModuleTest.Staff.class)
class SchedulerModuleTest extends CrmIntegrationTest {

	static class FakeStaff implements StaffGateway {

		final List<VisitTask> calls = new CopyOnWriteArrayList<>();
		/** "engineerId@date" for every certificate check, so a test can see who was checked for which day. */
		final List<String> checked = new CopyOnWriteArrayList<>();
		/** Visits whose task was cancelled. */
		final List<Long> cancelledTasks = new CopyOnWriteArrayList<>();
		List<String> warnings = List.of();
		boolean refuse;
		/** Work statuses Staff Management reports, by visit. */
		Map<Long, String> work = Map.of();

		@Override
		public String upsertVisitTask(VisitTask task) {
			if (refuse) {
				throw ApiException.conflict(null, "The task is already completed");
			}
			calls.add(task);
			return "T-" + task.visitId();
		}

		@Override
		public void cancelVisitTask(long visitId) {
			cancelledTasks.add(visitId);
		}

		@Override
		public List<String> certificateWarnings(long engineerUserId, LocalDate visitDate) {
			checked.add(engineerUserId + "@" + visitDate);
			return warnings;
		}

		@Override
		public Map<Long, String> workStatuses(Collection<Long> visitIds) {
			Map<Long, String> found = new HashMap<>();
			visitIds.stream().filter(work::containsKey).forEach((id) -> found.put(id, work.get(id)));
			return found;
		}
	}

	@TestConfiguration
	static class Staff {

		/** Stands in for Staff Management's own gateway in these tests. */
		@Bean
		@Primary
		FakeStaff fakeStaff() {
			return new FakeStaff();
		}
	}


	private static final LocalDate DAY = TODAY.plusDays(11);

	@Autowired
	SchedulerService scheduler;

	@Autowired
	RenewalPlanner renewals;

	@Autowired
	FakeStaff staff;

	long client;
	long machine;
	long request;

	@BeforeEach
	void data() {
		staff.calls.clear();
		staff.checked.clear();
		staff.cancelledTasks.clear();
		staff.warnings = List.of();
		staff.refuse = false;
		staff.work = Map.of();
		client = client("KG Hospital");
		machine = machine(client, "CF-1", "2024-11-01");
		request = request(client, machine);
	}

	private BookingForm booking(LocalDate date) {
		return new BookingForm(request, null, null, null, null, null, date);
	}

	/** The office books the date the hospital confirmed, for the request waiting in the Service module. */
	private long book() {
		return (long) scheduler.book(booking(DAY), accounts).get("id");
	}

	private static VisitForm move(LocalDate date, int version) {
		return new VisitForm(date, version, "Client asked", null);
	}

	private Map<String, Object> assign(long visitId, long engineerId, int version) {
		return scheduler.assignEngineer(visitId, new EngineerForm(engineerId, version, null, null), admin);
	}

	private SessionUser secondEngineer() {
		jdbc.sql("UPDATE app_user SET role = 'ENGINEER' WHERE id = :id").param("id", viewer.id()).update();
		return new SessionUser(viewer.id(), "viewer", "viewer", "ENGINEER");
	}

	private List<Map<String, Object>> calendar() {
		return calendar(null);
	}

	private List<Map<String, Object>> calendar(Long engineerId) {
		return items(scheduler.calendar(TODAY, TODAY.plusDays(40), engineerId, admin));
	}

	@SuppressWarnings("unchecked")
	private List<Map<String, Object>> history(long visitId) {
		return (List<Map<String, Object>>) scheduler.get(visitId, admin).get("history");
	}

	@SuppressWarnings("unchecked")
	private List<Map<String, Object>> cities(int days) {
		return (List<Map<String, Object>>) renewals.plan(days, admin).get("cities");
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> machines(Map<String, Object> city) {
		return (List<Map<String, Object>>) city.get("machines");
	}

	/* ---------- Booking: the office fixes the date, inside the Scheduler ---------- */

	@Test
	void bookingAWaitingRequestLeavesTheServiceModuleAlone() {
		long id = book();

		// Nothing is written to the Service module until an engineer is assigned.
		assertThat(requestStatus(request)).isEqualTo("NEW");
		assertThat(requests.get(request)).containsEntry("visitDate", null).containsEntry("engineer", null);
		assertThat(staff.calls).isEmpty();
		assertThat(calendar()).singleElement()
			.satisfies(v -> assertThat(v).containsEntry("clientName", "KG Hospital")
				.containsEntry("requestId", request)
				.containsEntry("engineerId", null)
				.containsEntry("status", "NEW"));
		assertThat(history(id)).singleElement()
			.satisfies(h -> assertThat(h).containsEntry("action", "SCHEDULED").containsEntry("by", "accounts"));
		assertThat(calendar(0L)).hasSize(1);
		assertThat(calendar(engineer.id())).isEmpty();
		assertThat(scheduler.forRequest(request, viewer)).get()
			.satisfies(v -> assertThat(v).containsEntry("visitDate", DAY.toString()));
	}

	@Test
	void bookingMachinesMakesTheRequestThroughTheServiceRules() {
		long other = client("Erode Scans");
		long first = machine(other, "ER-1", "2024-11-01");
		long second = machine(other, "ER-2", null);
		Map<String, Object> booked = scheduler.book(
				new BookingForm(null, other, List.of(first, second), "QA_TEST", "URGENT", "Call Dr. Mani first", DAY), accounts);

		long made = (long) booked.get("requestId");
		assertThat((String) booked.get("requestNo")).startsWith("BRS/");
		assertThat(requests.get(made)).containsEntry("status", "NEW").containsEntry("priority", "URGENT")
			.containsEntry("notes", "Call Dr. Mani first");
		assertThat(items(requests.get(made))).hasSize(2);
		assertThat(calendar()).extracting(v -> v.get("requestId")).containsExactly(made);

		// The Service rules still apply: CF-1 is already in an open QA request, and nothing is saved.
		long visits = count("visit");
		ApiException refused = refused(() -> scheduler.book(
				new BookingForm(null, client, List.of(machine), "QA_TEST", null, null, DAY), accounts));
		assertThat(refused.status().value()).isEqualTo(409);
		assertThat(count("visit")).isEqualTo(visits);
		assertThat(refused(() -> scheduler.book(new BookingForm(null, client, List.of(first), null, null, null, DAY),
				accounts)).field()).isEqualTo("items");
		assertThat(refused(() -> scheduler.book(new BookingForm(null, null, List.of(first), null, null, null, DAY),
				accounts)).field()).isEqualTo("clientId");
		assertThat(refused(() -> scheduler.book(new BookingForm(null, other, List.of(), null, null, null, DAY),
				accounts)).field()).isEqualTo("items");
	}

	@Test
	void aRequestIsBookedOnlyOnce() {
		book();
		assertThat(refused(this::book).status().value()).isEqualTo(409);
		assertThat(count("visit")).isEqualTo(1);
	}

	@Test
	void twoPeopleBookingAtOnceMakeOneVisit() throws Exception {
		Callable<Boolean> attempt = () -> {
			try {
				book();
				return true;
			}
			catch (ApiException ex) {
				// The second booking must be refused as a conflict, not for any other reason.
				if (ex.status().value() != 409) {
					throw ex;
				}
				return false;
			}
		};
		int booked = 0;
		try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
			for (Future<Boolean> result : pool.invokeAll(List.of(attempt, attempt))) {
				booked += result.get() ? 1 : 0;
			}
		}
		assertThat(booked).isEqualTo(1);
		assertThat(count("visit")).isEqualTo(1);
	}

	@Test
	void theDateAndRequestAreChecked() {
		assertThat(refused(() -> scheduler.book(booking(null), accounts)).field()).isEqualTo("visitDate");
		assertThat(refused(() -> scheduler.book(booking(TODAY.minusDays(1)), accounts)).field()).isEqualTo("visitDate");
		requests.cancel(request, "Client closed the clinic", admin);
		assertThat(refused(this::book).field()).isEqualTo("requestId");
		assertThat(count("visit")).isZero();
	}

	@Test
	void aRequestWithoutMachinesIsRefused() {
		jdbc.sql("DELETE FROM service_request_item").update();
		assertThat(refused(this::book).field()).isEqualTo("requestId");
	}

	@Test
	void severalVisitsOnOneDayAreFine() {
		book();
		long other = client("Erode Scans");
		request = request(other, machine(other, "CF-2", null));
		book();
		assertThat(calendar()).hasSize(2);
	}

	/* ---------- Assigning: Staff Management picks the engineer ---------- */

	@Test
	void assigningTheEngineerSchedulesTheRequestAndCreatesTheTask() {
		long id = book();
		Map<String, Object> result = assign(id, engineer.id(), 1);

		assertThat(result).containsEntry("taskCreated", true);
		assertThat(requestStatus(request)).isEqualTo("SCHEDULED");
		assertThat(requests.get(request)).containsEntry("engineer", "engineer").containsEntry("visitDate", DAY.toString());
		assertThat(staff.calls).containsExactly(
				new StaffGateway.VisitTask(id, request, (String) requests.get(request).get("requestNo"), engineer.id(), DAY));
		assertThat(calendar(engineer.id())).singleElement()
			.satisfies(v -> assertThat(v).containsEntry("staffTaskRef", "T-" + id).containsEntry("status", "SCHEDULED"));
		assertThat(calendar(0L)).isEmpty();
		assertThat(history(id).getFirst()).containsEntry("action", "REASSIGNED")
			.containsEntry("oldEngineer", null)
			.containsEntry("newEngineer", "engineer")
			.containsEntry("by", "admin");
	}

	@Test
	void changingTheEngineerUpdatesTheSameTask() {
		long id = book();
		assign(id, engineer.id(), 1);
		SessionUser second = secondEngineer();
		assign(id, second.id(), 2);

		assertThat(requests.get(request)).containsEntry("engineer", "viewer").containsEntry("status", "SCHEDULED");
		assertThat(staff.calls).hasSize(2).extracting(StaffGateway.VisitTask::visitId).containsOnly(id);
		assertThat(history(id).getFirst()).containsEntry("oldEngineer", "engineer").containsEntry("newEngineer", "viewer");
		assertThat(refused(() -> assign(id, second.id(), 3)).field()).isEqualTo("engineerId");
		assertThat(refused(() -> assign(id, accounts.id(), 3)).field()).isEqualTo("engineerId");
		assertThat(count("visit")).isEqualTo(1);
	}

	@Test
	void anEngineerHasOneVisitADay() {
		long first = book();
		assign(first, engineer.id(), 1);
		long second = (long) scheduler.book(new BookingForm(request(client, machine(client, "CF-2", "2024-11-01")), null,
				null, null, null, null, DAY), accounts).get("id");
		ApiException busy = refused(() -> assign(second, engineer.id(), 1));
		assertThat(busy.field()).isEqualTo("engineerId");
		assertThat(busy.getMessage()).contains("already assigned on " + DAY);
		// Another day is fine.
		scheduler.change(second, move(DAY.plusDays(1), 1), accounts);
		assign(second, engineer.id(), 2);
	}

	@Test
	void expiredCertificateWarnsUntilAccepted() {
		long id = book();
		staff.warnings = List.of("RSO certificate expired on 1 Nov 2026");
		ApiException warning = refused(() -> assign(id, engineer.id(), 1));
		assertThat(warning.field()).isEqualTo("acknowledge");
		assertThat(warning.getMessage()).contains("RSO certificate expired");
		assertThat(requestStatus(request)).isEqualTo("NEW");

		scheduler.assignEngineer(id, new EngineerForm(engineer.id(), 1, null, true), admin);
		assertThat((String) history(id).getFirst().get("warnings")).contains("RSO");

		// Moving the date asks again for the new date.
		assertThat(refused(() -> scheduler.change(id, move(DAY.plusDays(1), 2), accounts)).field()).isEqualTo("acknowledge");
		scheduler.change(id, new VisitForm(DAY.plusDays(1), 2, null, true), accounts);
		assertThat(requests.get(request)).containsEntry("visitDate", DAY.plusDays(1).toString());
		// Each check was for the assigned engineer on the date being booked.
		assertThat(staff.checked).containsOnly(engineer.id() + "@" + DAY, engineer.id() + "@" + DAY.plusDays(1));
	}

	@Test
	void whenStaffRefusesNothingIsSaved() {
		long id = book();
		staff.refuse = true;
		refused(() -> assign(id, engineer.id(), 1));
		assertThat(requestStatus(request)).isEqualTo("NEW");
		assertThat(calendar(0L)).hasSize(1);
		assertThat(history(id)).hasSize(1);
	}

	/* ---------- Moving the date ---------- */

	@Test
	void reschedulingKeepsTheEngineerAndTellsTheServiceModule() {
		long id = book();
		assign(id, engineer.id(), 1);
		scheduler.change(id, move(DAY.plusDays(2), 2), accounts);

		assertThat(requests.get(request)).containsEntry("status", "SCHEDULED")
			.containsEntry("visitDate", DAY.plusDays(2).toString())
			.containsEntry("engineer", "engineer");
		assertThat(history(id).getFirst()).containsEntry("action", "RESCHEDULED")
			.containsEntry("oldDate", DAY.toString())
			.containsEntry("newDate", DAY.plusDays(2).toString())
			.containsEntry("reason", "Client asked")
			.containsEntry("by", "accounts");
		assertThat(staff.calls).hasSize(2);
		assertThat(staff.calls.getLast().visitDate()).isEqualTo(DAY.plusDays(2));
		assertThat(staff.calls.getLast().visitId()).isEqualTo(id);
	}

	@Test
	void reschedulingBeforeAssignmentStaysInTheScheduler() {
		long id = book();
		assertThat(scheduler.change(id, move(DAY.plusDays(2), 1), accounts)).containsEntry("taskCreated", false);
		assertThat(staff.calls).isEmpty();
		assertThat(requests.get(request)).containsEntry("status", "NEW").containsEntry("visitDate", null);
		assertThat(calendar()).singleElement()
			.satisfies(v -> assertThat(v).containsEntry("visitDate", DAY.plusDays(2).toString()));
	}

	@Test
	void anOldPageCannotOverwriteANewerChange() {
		long id = book();
		scheduler.change(id, move(DAY.plusDays(2), 1), accounts);
		assertThat(refused(() -> scheduler.change(id, move(DAY.plusDays(5), 1), accounts)).status().value())
			.isEqualTo(409);
		assertThat(refused(() -> assign(id, engineer.id(), 1)).status().value()).isEqualTo(409);
		assertThat(calendar().getFirst()).containsEntry("visitDate", DAY.plusDays(2).toString());
	}

	@Test
	void anUnchangedDateIsRefused() {
		long id = book();
		assertThat(refused(() -> scheduler.change(id, move(DAY, 1), accounts)).field()).isEqualTo("visitDate");
		assertThat(refused(() -> scheduler.change(id, move(TODAY.minusDays(1), 1), accounts)).field())
			.isEqualTo("visitDate");
	}

	@Test
	void startedWorkCannotBeChanged() {
		long id = book();
		assign(id, engineer.id(), 1);
		requests.markItemInProgress(request, machine, engineer);
		assertThat(calendar()).hasSize(1);
		assertThat(refused(() -> scheduler.change(id, move(DAY.plusDays(1), 2), accounts)).getMessage())
			.contains("started");
		assertThat(refused(() -> assign(id, secondEngineer().id(), 2)).getMessage()).contains("started");
	}

	@Test
	void completedAndCancelledLeaveTheCalendarButStayInHistory() {
		long done = book();
		assign(done, engineer.id(), 1);
		requests.markItemReportIssued(request, machine, "ULR-1", TODAY, admin);
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");

		long other = client("Erode Scans");
		request = request(other, machine(other, "CF-2", null));
		long cancelled = book();
		requests.cancel(request, "Client closed the clinic", admin);

		assertThat(calendar()).isEmpty();
		assertThat(items(scheduler.all(null, admin))).hasSize(2);
		assertThat(refused(() -> scheduler.change(cancelled, move(DAY.plusDays(1), 1), accounts)).getMessage())
			.contains("closed");
	}

	/* ---------- One request over several visits (SC-10) ---------- */

	private long bookMachines(LocalDate date, Long... machines) {
		return (long) scheduler.book(new BookingForm(request, null, List.of(machines), null, null, null, date), accounts)
			.get("id");
	}

	@SuppressWarnings("unchecked")
	private List<Map<String, Object>> machineList(long visitId) {
		return (List<Map<String, Object>>) scheduler.get(visitId, admin).get("machineList");
	}

	private Map<String, Object> requestMachine(long equipmentId) {
		return scheduler.requestMachines(request, accounts).stream()
			.filter(m -> ((Number) m.get("id")).longValue() == equipmentId)
			.findFirst()
			.orElseThrow();
	}

	@Test
	void aRequestCanBeSplitOverTwoDays() {
		long second = machine(client, "CF-2", "2024-11-01");
		requests.cancel(request, "Replaced by a bigger request", admin);
		request = request(client, machine, second);

		long firstDay = bookMachines(DAY, machine);
		assertThat(machineList(firstDay)).extracting(m -> m.get("serialNo")).containsExactly("CF-1");
		assertThat(requestMachine(machine)).containsEntry("free", false).containsEntry("visitDate", DAY.toString());
		assertThat(requestMachine(second)).containsEntry("free", true);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> waiting = (List<Map<String, Object>>) scheduler.options(null, accounts).get("requests");
		assertThat(waiting).singleElement().satisfies(r -> assertThat(r).containsEntry("machines", 1L));

		// A machine already on a visit can't be picked again.
		assertThat(refused(() -> bookMachines(DAY.plusDays(1), machine)).field()).isEqualTo("machines");

		long secondDay = bookMachines(DAY.plusDays(1), second);
		assertThat(machineList(secondDay)).extracting(m -> m.get("serialNo")).containsExactly("CF-2");
		assertThat((List<?>) scheduler.options(null, accounts).get("requests")).isEmpty();
		assertThat(refused(this::book).status().value()).isEqualTo(409);
		assertThat(calendar()).extracting(v -> v.get("machines")).containsExactly(1L, 1L);

		// Service keeps one date and engineer: those of the earliest visit with an engineer.
		assign(secondDay, engineer.id(), 1);
		assertThat(requests.get(request)).containsEntry("status", "SCHEDULED")
			.containsEntry("visitDate", DAY.plusDays(1).toString()).containsEntry("engineer", "engineer");
		SessionUser other = secondEngineer();
		assign(firstDay, other.id(), 1);
		assertThat(requests.get(request)).containsEntry("visitDate", DAY.toString()).containsEntry("engineer", "viewer");
		assertThat(scheduler.visitsOf(request, admin)).extracting(v -> v.get("id")).containsExactly(firstDay, secondDay);
		assertThat(scheduler.forRequest(request, admin)).get().satisfies(v -> assertThat(v).containsEntry("id", firstDay));

		// Calling off the first day: Service moves to the second, and CF-1 waits for a visit again.
		scheduler.cancel(firstDay, cancelling(2), accounts);
		assertThat(requests.get(request)).containsEntry("status", "SCHEDULED")
			.containsEntry("visitDate", DAY.plusDays(1).toString()).containsEntry("engineer", "engineer");
		assertThat(requestMachine(machine)).containsEntry("free", true);
		assertThat(machineList(firstDay)).extracting(m -> m.get("serialNo")).containsExactly("CF-1");
		assertThat(bookMachines(DAY.plusDays(2))).isPositive();
	}

	@Test
	void workOnOneDayLeavesTheOtherDayOpen() {
		long second = machine(client, "CF-2", "2024-11-01");
		long third = machine(client, "CF-4", "2024-11-01");
		requests.cancel(request, "Replaced by a bigger request", admin);
		request = request(client, machine, second, third);
		long firstDay = bookMachines(DAY, machine);
		assign(firstDay, engineer.id(), 1);
		long secondDay = bookMachines(DAY.plusDays(1), second);
		requests.markItemInProgress(request, machine, engineer);
		assertThat(requestStatus(request)).isEqualTo("IN_PROGRESS");

		assertThat(refused(() -> scheduler.change(firstDay, move(DAY.plusDays(3), 2), accounts)).getMessage())
			.contains("started");
		assertThat(state(firstDay)).isEqualTo("STARTED");
		assertThat(state(secondDay)).isEqualTo("BOOKED");

		// The other day can still be moved and given an engineer; Service, now in progress, is left alone.
		scheduler.change(secondDay, move(DAY.plusDays(2), 1), accounts);
		assign(secondDay, secondEngineer().id(), 2);
		assertThat(requests.get(request)).containsEntry("status", "IN_PROGRESS")
			.containsEntry("visitDate", DAY.toString()).containsEntry("engineer", "engineer");
		assertThat(historyRow(secondDay)).containsEntry("canCancel", true);
		assertThat(historyRow(firstDay)).containsEntry("canCancel", false);

		// The machine still on no visit can be booked while work is in progress.
		assertThat((List<?>) scheduler.options(null, accounts).get("requests")).hasSize(1);
		long thirdDay = bookMachines(DAY.plusDays(4));
		assertThat(machineList(thirdDay)).extracting(m -> m.get("serialNo")).containsExactly("CF-4");
	}

	@Test
	void renewalShowsTheVisitEachMachineIsOn() {
		long second = machine(client, "CF-2", "2024-11-01");
		requests.cancel(request, "Replaced by a bigger request", admin);
		request = request(client, machine, second);
		long firstDay = bookMachines(DAY, machine);
		Map<String, Object> other = machines(cities(30).getFirst()).stream()
			.filter(m -> "CF-2".equals(m.get("serialNo"))).findFirst().orElseThrow();
		assertThat(other).containsEntry("openRequestId", request).containsEntry("visitId", null);
		assertThat(machines(cities(30).getFirst()).getFirst()).containsEntry("visitId", firstDay);
	}

	/* ---------- Visit states ---------- */

	private Object state(long visitId) {
		return scheduler.get(visitId, admin).get("state");
	}

	@Test
	void theVisitStateFollowsTheWorkOnItsMachines() {
		long first = machine(client, "CF-3", "2024-11-01");
		long second = machine(client, "CF-2", "2024-11-01");
		request = request(client, first, second);
		long id = book();
		assertThat(state(id)).isEqualTo("BOOKED");
		assertThat(calendar()).singleElement().satisfies(v -> assertThat(v).containsEntry("state", "BOOKED"));

		// The date passed and nobody started.
		jdbc.sql("UPDATE visit SET visit_date = :day WHERE id = :id").param("day", TODAY.minusDays(1)).param("id", id).update();
		assertThat(state(id)).isEqualTo("MISSED");
		jdbc.sql("UPDATE visit SET visit_date = :day WHERE id = :id").param("day", DAY).param("id", id).update();

		assign(id, engineer.id(), 1);
		requests.markItemInProgress(request, second, engineer);
		assertThat(state(id)).isEqualTo("STARTED");

		requests.markItemReportIssued(request, second, "ULR-2", TODAY, admin);
		assertThat(state(id)).isEqualTo("PARTLY_DONE");
		assertThat(historyRow(id)).containsEntry("state", "PARTLY_DONE").containsEntry("machinesReported", 1L);

		requests.markItemReportIssued(request, first, "ULR-3", TODAY, admin);
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");
		assertThat(state(id)).isEqualTo("DONE");
	}

	@Test
	void aMachineNotTestedLeavesTheVisitPartlyDone() {
		long first = machine(client, "CF-3", "2024-11-01");
		long second = machine(client, "CF-2", "2024-11-01");
		request = request(client, first, second);
		long id = book();
		assign(id, engineer.id(), 1);
		requests.markItemReportIssued(request, second, "ULR-2", TODAY, admin);
		long item = jdbc.sql("SELECT id FROM service_request_item WHERE request_id = :r AND equipment_id = :e")
			.param("r", request).param("e", first).query(Long.class).single();
		requests.markNotTested(request, item, "Machine switched off by the hospital", admin);
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");
		assertThat(state(id)).isEqualTo("PARTLY_DONE");

		long cancelled = client("Erode Scans");
		request = request(cancelled, machine(cancelled, "ER-1", null));
		long off = book();
		scheduler.cancel(off, cancelling(1), accounts);
		assertThat(state(off)).isEqualTo("CANCELLED");
	}

	/* ---------- Cancelling ---------- */

	private static CancelForm cancelling(int version) {
		return new CancelForm(version, "Hospital postponed the QA");
	}

	private Map<String, Object> historyRow(long visitId) {
		return items(scheduler.all(null, accounts)).stream()
			.filter(v -> ((Number) v.get("id")).longValue() == visitId)
			.findFirst()
			.orElseThrow();
	}

	@Test
	void historyShowsTheWorkStatusStaffManagementReports() {
		long started = book();
		long other = client("Erode Scans");
		request = request(other, machine(other, "CF-2", null));
		long waiting = book();
		staff.work = Map.of(started, "IN_PROGRESS");

		assertThat(historyRow(started)).containsEntry("workStatus", "IN_PROGRESS");
		assertThat(historyRow(waiting)).containsEntry("workStatus", null);
	}

	@Test
	void cancellingABookingKeepsItInHistoryAndTheRequestCanBeBookedAgain() {
		long id = book();
		assertThat(historyRow(id)).containsEntry("canCancel", true);
		scheduler.cancel(id, cancelling(1), accounts);

		assertThat(calendar()).isEmpty();
		assertThat(requestStatus(request)).isEqualTo("NEW");
		assertThat(staff.cancelledTasks).isEmpty();
		assertThat(historyRow(id)).containsEntry("cancelReason", "Hospital postponed the QA")
			.containsEntry("canCancel", false);
		assertThat(history(id).getFirst()).containsEntry("action", "CANCELLED").containsEntry("by", "accounts");
		assertThat(scheduler.get(id, admin)).containsEntry("canChange", false).containsEntry("canCancel", false)
			.containsEntry("canAssign", false);
		assertThat(scheduler.forRequest(request, admin)).isEmpty();

		// The request waits again and gets a new visit.
		assertThat((List<?>) scheduler.options(null, accounts).get("requests")).hasSize(1);
		long again = book();
		assertThat(again).isNotEqualTo(id);
		assertThat(calendar()).singleElement().satisfies(v -> assertThat(v).containsEntry("id", again));
		assertThat(scheduler.forRequest(request, admin)).get().satisfies(v -> assertThat(v).containsEntry("id", again));
	}

	@Test
	void cancellingAfterAssignmentTellsServiceAndStaffManagement() {
		long id = book();
		assign(id, engineer.id(), 1);
		assertThat(requestStatus(request)).isEqualTo("SCHEDULED");

		scheduler.cancel(id, cancelling(2), accounts);
		assertThat(requests.get(request)).containsEntry("status", "NEW").containsEntry("visitDate", null)
			.containsEntry("engineer", null);
		assertThat(staff.cancelledTasks).containsExactly(id);
		assertThat(items(scheduler.calendar(TODAY, DAY, null, engineer))).isEmpty();
	}

	@Test
	void aCancelledVisitCannotBeChangedAndNeedsAReason() {
		long id = book();
		assertThat(refused(() -> scheduler.cancel(id, new CancelForm(1, "short"), accounts)).field()).isEqualTo("reason");
		assertThat(refused(() -> scheduler.cancel(id, new CancelForm(1, null), accounts)).field()).isEqualTo("reason");
		assertThat(refused(() -> scheduler.cancel(id, cancelling(9), accounts)).status().value()).isEqualTo(409);
		scheduler.cancel(id, cancelling(1), accounts);

		for (Runnable change : List.<Runnable>of(() -> scheduler.cancel(id, cancelling(2), accounts),
				() -> scheduler.change(id, move(DAY.plusDays(1), 2), accounts), () -> assign(id, engineer.id(), 2))) {
			assertThat(refused(change::run).getMessage()).contains("cancelled");
		}
		for (SessionUser user : List.of(engineer, viewer)) {
			assertThat(refused(() -> scheduler.cancel(id, cancelling(2), user)).status().value()).isEqualTo(403);
		}
	}

	@Test
	void startedWorkCannotBeCancelledHere() {
		long id = book();
		assign(id, engineer.id(), 1);
		requests.markItemInProgress(request, machine, engineer);
		assertThat(historyRow(id)).containsEntry("canCancel", false);
		assertThat(refused(() -> scheduler.cancel(id, cancelling(2), accounts)).getMessage()).contains("started");
	}

	/* ---------- Who sees and does what ---------- */

	@Test
	void engineersSeeOnlyTheirOwnVisits() {
		long id = book();
		assertThat(items(scheduler.calendar(TODAY, DAY, null, engineer))).isEmpty();
		assign(id, engineer.id(), 1);
		assertThat(items(scheduler.calendar(TODAY, DAY, null, engineer))).hasSize(1);
		assertThat(scheduler.get(id, engineer)).containsEntry("canChange", false).containsEntry("canAssign", false);

		SessionUser second = secondEngineer();
		assertThat(items(scheduler.calendar(TODAY, DAY, null, second))).isEmpty();
		assertThat(items(scheduler.calendar(TODAY, DAY, engineer.id(), second))).isEmpty();
		assertThat(items(scheduler.all(null, second))).isEmpty();
		assertThat(refused(() -> scheduler.get(id, second)).status().value()).isEqualTo(404);
		assertThat(scheduler.forRequest(request, second)).isEmpty();
		assertThat(scheduler.calendar(TODAY, DAY, null, second)).doesNotContainKey("engineers");

		assign(id, second.id(), 2);
		assertThat(items(scheduler.calendar(TODAY, DAY, null, second))).hasSize(1);
		assertThat(items(scheduler.calendar(TODAY, DAY, null, engineer))).isEmpty();
	}

	@Test
	void theEngineerFilterListsEngineersWithOpenVisits() {
		long id = book();
		assign(id, engineer.id(), 1);
		SessionUser second = secondEngineer();
		assertThat((List<?>) scheduler.calendar(TODAY, DAY, null, accounts).get("engineers")).hasSize(2);

		// A disabled engineer stays in the filter while they still have open visits.
		jdbc.sql("UPDATE app_user SET active = FALSE WHERE id IN (:ids)")
			.param("ids", List.of(engineer.id(), second.id()))
			.update();
		assertThat((List<?>) scheduler.calendar(TODAY, DAY, null, accounts).get("engineers")).hasSize(1);
		assertThat((List<?>) scheduler.calendar(DAY.plusDays(1), DAY.plusDays(2), null, accounts).get("engineers"))
			.isEmpty();
	}

	@Test
	void theOfficeBooksAndManagersAssign() {
		long id = book();
		assertThat(scheduler.get(id, accounts)).containsEntry("canChange", true).containsEntry("canAssign", false);
		assertThat(scheduler.get(id, admin)).containsEntry("canChange", true).containsEntry("canAssign", true);
		assertThat(scheduler.calendar(TODAY, DAY, null, accounts)).containsEntry("canBook", true);
		assertThat(renewals.plan(30, accounts)).containsEntry("canBook", true);

		assertThat(refused(() -> scheduler.assignEngineer(id, new EngineerForm(engineer.id(), 1, null, null), accounts))
			.status().value()).isEqualTo(403);
		assertThat(refused(() -> scheduler.engineers(accounts)).status().value()).isEqualTo(403);
		assertThat(scheduler.engineers(admin)).extracting(e -> e.get("name")).containsExactly("engineer");

		for (SessionUser user : List.of(engineer, viewer)) {
			assertThat(refused(() -> scheduler.book(booking(DAY), user)).status().value()).isEqualTo(403);
			assertThat(refused(() -> scheduler.change(id, move(DAY.plusDays(1), 1), user)).status().value())
				.isEqualTo(403);
			assertThat(refused(() -> scheduler.assignEngineer(id, new EngineerForm(engineer.id(), 1, null, null), user))
				.status().value()).isEqualTo(403);
			assertThat(refused(() -> renewals.plan(30, user)).status().value()).isEqualTo(403);
			assertThat(refused(() -> scheduler.options(null, user)).status().value()).isEqualTo(403);
		}
		assertThat(refused(() -> scheduler.calendar(TODAY, DAY, null, viewer)).status().value()).isEqualTo(403);
		assertThat(refused(() -> scheduler.all(null, viewer)).status().value()).isEqualTo(403);
		assertThat(refused(() -> scheduler.get(id, viewer)).status().value()).isEqualTo(403);
	}

	@Test
	void aTechnicalManagerBooksWaitingRequestsOnly() {
		// SC-21: raising a request is the Service module's rule (Admin, Accounts), so a new visit is refused up front.
		jdbc.sql("UPDATE app_user SET role = 'TECHNICAL_MANAGER' WHERE id = :id").param("id", viewer.id()).update();
		SessionUser manager = new SessionUser(viewer.id(), "viewer", "viewer", "TECHNICAL_MANAGER");
		assertThat(scheduler.options(null, manager)).containsEntry("canRequest", false);
		assertThat(scheduler.options(null, accounts)).containsEntry("canRequest", true);

		ApiException refusal = refused(() -> scheduler.book(
				new BookingForm(null, client, List.of(machine(client, "CF-9", null)), "QA_TEST", null, null, DAY), manager));
		assertThat(refusal.status().value()).isEqualTo(403);
		assertThat(refusal.getMessage()).contains("waiting request");
		assertThat(items(scheduler.all(null, admin))).isEmpty();

		assertThat(scheduler.book(booking(DAY), manager)).containsEntry("requestId", request);
	}

	@Test
	void onlyRequestsWithoutAVisitAreOffered() {
		assertThat((List<?>) scheduler.options(request, accounts).get("requests")).hasSize(1);
		book();
		assertThat((List<?>) scheduler.options(request, accounts).get("requests")).isEmpty();
	}

	/* ---------- Renewal reminder ---------- */

	@Test
	void renewalsAreGroupedByCityWithinTheWindow() {
		// Next due is the last QA + 24 months - 1 day. Today is 29 Nov 2026, so CF-1 is overdue.
		machine(client, "D30", "2024-12-30"); // due 29 Dec 2026, 30 days
		machine(client, "D31", "2024-12-31"); // due 30 Dec 2026, 31 days
		machine(client, "D90", "2025-02-28"); // due 27 Feb 2027, 90 days
		machine(client, "D91", "2025-03-01"); // due 28 Feb 2027, 91 days
		machine(client, "NOQA", null);
		equipment.decommission(machine(client, "GONE", "2024-01-01"), "Replaced by new unit", TODAY, admin);
		long erode = (long) clients.create(clientForm("Erode Scans", "Erode", "Tamil Nadu", null), admin).get("id");
		machine(erode, "E1", "2024-12-01");

		// A machine never tested has no due date: it is due now, first in its city, in every window (SC-25).
		assertThat(cities(30)).extracting(city -> city.get("city")).containsExactly("Coimbatore", "Erode");
		assertThat(machines(cities(30).getFirst())).extracting(row -> row.get("serialNo"))
			.containsExactly("NOQA", "CF-1", "D30");
		assertThat(machines(cities(30).getFirst()).getFirst()).containsEntry("nextDueDate", null)
			.containsEntry("daysLeft", null);
		assertThat(renewals.plan(60, admin)).containsEntry("total", 5L);
		assertThat(renewals.plan(90, admin)).containsEntry("total", 6L);
		assertThat(refused(() -> renewals.plan(45, admin)).field()).isEqualTo("days");
	}

	@Test
	void renewalShowsTheOpenRequestAndItsVisit() {
		assertThat(machines(cities(30).getFirst()).getFirst()).containsEntry("openRequestId", request)
			.containsEntry("visitId", null);
		long id = book();
		assertThat(machines(cities(30).getFirst()).getFirst()).containsEntry("visitId", id)
			.containsEntry("visitDate", DAY.toString());
	}
}
