package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.accounts.InvoiceForm;
import com.becq.qamanager.accounts.InvoiceService;
import com.becq.qamanager.accounts.ReceiptForm;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.dashboard.DashboardService;
import com.becq.qamanager.scheduler.BookingForm;
import com.becq.qamanager.scheduler.EngineerForm;
import com.becq.qamanager.scheduler.SchedulerService;
import com.becq.qamanager.settings.UserAdminService;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.server.ResponseStatusException;

class DashboardModuleTest extends CrmIntegrationTest {

	@Autowired DashboardService dashboard;
	@Autowired SchedulerService scheduler;
	@Autowired InvoiceService invoices;
	@Autowired UserAdminService users;
	@Value("${local.server.port}") int port;

	@Test
	void endpointsUseTheSessionAndAcceptIsoDateFilters() throws Exception {
		URI base = URI.create("http://127.0.0.1:" + port);
		var cookies = new CookieManager();
		try (var http = HttpClient.newBuilder().cookieHandler(cookies).build()) {
			String period = "/api/dashboard/period?from=" + TODAY + "&to=" + TODAY;
			assertThat(read(http, base.resolve(period)).statusCode()).isEqualTo(401);
			assertThat(read(http, base.resolve("/api/auth/csrf")).statusCode()).isEqualTo(200);
			String csrf = cookies.getCookieStore().getCookies().stream()
				.filter(cookie -> cookie.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
			var login = HttpRequest.newBuilder(base.resolve("/api/auth/login")).header("X-XSRF-TOKEN", csrf)
				.header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString("""
						{"username":"engineer", "password":"%s"}
						""".formatted(PASSWORD))).build();
			assertThat(http.send(login, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(200);
			// The app's sign-in call, also when no site address is set, and the Dashboard's request tabs.
			var me = read(http, base.resolve("/api/settings/me"));
			assertThat(me.statusCode()).isEqualTo(200);
			assertThat(me.body()).contains("vaultAllowed", "publicBaseUrl");
			var queue = read(http, base.resolve("/api/requests/queue"));
			assertThat(queue.statusCode()).isEqualTo(200);
			assertThat(queue.body()).contains("NEW", "SCHEDULED", "IN_PROGRESS");
			var response = read(http, base.resolve(period));
			assertThat(response.statusCode()).isEqualTo(200);
			assertThat(response.body()).contains("completedQa").doesNotContain("finance", "requests");
			assertThat(read(http, base.resolve("/api/dashboard/equipment?status=VALID")).statusCode()).isEqualTo(403);
			assertThat(read(http, base.resolve(period.replace(TODAY.toString() + "&", TODAY.plusDays(1) + "&"))).statusCode())
				.isEqualTo(400);
		}
	}

	@Test
	void equipmentBucketsMatchCrmAndQaOutcomesUseTestDates() {
		long client = invoiceClient("Coimbatore Hospital");
		long overdue = machine(client, "DASH-1", "2024-10-01");
		long dueSoon = machine(client, "DASH-2", "2024-12-01");
		long valid = machine(client, "DASH-3", "2025-05-01");
		machine(client, "DASH-4", null);
		long retired = machine(client, "DASH-5", null);
		equipment.decommission(retired, "Unit permanently retired", TODAY, admin);
		equipment.applyQaResult(overdue, TODAY.minusDays(1), "FAIL", engineer);
		equipment.applyQaResult(valid, TODAY.minusDays(5), "PASS", engineer);
		equipment.applyQaResult(valid, TODAY.minusDays(8), "FAIL", engineer);
		request(client, dueSoon);

		var current = dashboard.current(admin);
		assertThat(rows(current.get("equipment"))).extracting(row -> row.get("dueStatus"))
			.containsExactlyInAnyOrder("OVERDUE", "DUE_SOON", "VALID", "NO_QA");
		assertThat(map(current.get("failedQa"))).containsEntry("count", 1L);
		assertThat(items(dashboard.equipmentDetails("VALID", 1, admin))).extracting(row -> row.get("id")).containsExactly(valid);

		var period = dashboard.period(TODAY.minusDays(6), TODAY, client, "C_ARM", admin);
		assertThat(rows(period.get("qa"))).extracting(row -> row.get("result")).containsExactlyInAnyOrder("PASS", "FAIL");
		assertThat(rows(period.get("requests"))).hasSize(1);
		assertThat(items(dashboard.requestDetails(TODAY, TODAY, "NEW", client, "MAMMOGRAPHY", 1, admin))).isEmpty();
		assertThat(items(dashboard.requestDetails(TODAY, TODAY, "NEW", client, "C_ARM", 1, admin))).hasSize(1);
		assertThat(rows(dashboard.period(TODAY, TODAY, client, "MAMMOGRAPHY", admin).get("requests"))).isEmpty();
		assertThat(map(dashboard.current(admin).get("summary"))).containsEntry("overdue", 1L);
	}

	@Test
	void engineerOnlyReceivesAssignedWorkAndManagerProfilesDoNotGrantFinancialAccess() {
		long client = invoiceClient("Operations Hospital");
		long ownRequest = request(client, machine(client, "OWN-QA", null));
		long unassigned = request(client, machine(client, "UNASSIGNED-QA", null));
		long ownVisit = book(ownRequest);
		book(unassigned);
		int version = ((Number) scheduler.get(ownVisit, admin).get("version")).intValue();
		scheduler.assignEngineer(ownVisit, new EngineerForm(engineer.id(), version, null, true), admin);

		var own = dashboard.current(engineer);
		assertThat(own).doesNotContainKeys("finance", "equipment", "compliance", "failedQa");
		assertThat(rows(map(own.get("visits")).get("today"))).extracting(row -> row.get("id")).containsExactly(ownVisit);
		assertThat(rows(own.get("workQueue"))).extracting(row -> row.get("id")).containsExactly(ownRequest);
		assertThat(map(own.get("assignedQa"))).containsEntry("count", 1L);
		assertThat(dashboard.period(TODAY, TODAY, null, null, engineer)).containsOnlyKeys("workload", "completedQa");
		assertThatThrownBy(() -> dashboard.equipmentDetails("NO_QA", 1, engineer)).isInstanceOf(ResponseStatusException.class)
			.hasMessageContaining("403");
		assertThatThrownBy(() -> dashboard.requestDetails(TODAY, TODAY, "NEW", null, null, 1, accounts))
			.isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
		assertThat(dashboard.current(accounts)).containsKey("finance").doesNotContainKeys("workQueue", "visits", "compliance");
		assertThat(dashboard.current(viewer)).containsKey("equipment").doesNotContainKeys("finance", "visits", "failedQa");

		var technical = new SessionUser(viewer.id(), "technical", "Technical Manager", "TECHNICAL_MANAGER");
		var quality = new SessionUser(viewer.id(), "quality", "Quality Manager", "QUALITY_MANAGER");
		assertThat(dashboard.current(technical)).containsKeys("visits", "failedQa").doesNotContainKeys("finance", "compliance");
		assertThat(dashboard.current(quality)).containsKey("compliance").doesNotContainKeys("finance", "visits", "equipment");
	}

	@Test
	void reportsWaitingForReviewAreCountedForReviewersAndReturnedOnesForTheirTester() {
		report("QA-1", "SUBMITTED", engineer.id());
		report("QA-2", "SUBMITTED", null);
		report("QA-3", "RETURNED", engineer.id());
		report("QA-4", "DRAFT", null);

		var reviews = map(dashboard.current(admin).get("reviews"));
		assertThat(reviews).containsEntry("pending", 2L).containsEntry("returned", 1L);
		assertThat(rows(reviews.get("items"))).extracting(row -> row.get("qaNo")).containsExactly("QA-1", "QA-2");
		var returned = map(dashboard.current(engineer).get("returnedReports"));
		assertThat(returned).containsEntry("count", 1L);
		assertThat(rows(returned.get("items"))).extracting(row -> row.get("qaNo")).containsExactly("QA-3");
		assertThat(dashboard.current(engineer)).doesNotContainKey("reviews");
		assertThat(dashboard.current(accounts)).doesNotContainKeys("reviews", "returnedReports");
	}

	@Test
	void instrumentStaffAndLicenceExpiriesAreAlertedWithinEachWindow() {
		jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, serial_no, valid_until) VALUES
				    ('Dosimeter', 'Dosimeter', 'RTI', 'D-1', :today + 10), ('kVp meter', 'kVp', 'RTI', 'K-1', :today + 100),
				    ('Survey meter', 'Survey', 'RTI', 'S-1', NULL);
				INSERT INTO staff (name, active, rso_valid_until, tld_next_exchange) VALUES
				    ('Anu', TRUE, :today - 2, :today + 20), ('Bala', FALSE, :today - 2, NULL), ('Chitra', TRUE, :today + 90, NULL);
				INSERT INTO becq_authorisation (authorisation_type, certificate_no, valid_from, valid_until) VALUES
				    ('Registration', 'R-1', :today - 400, :today - 30), ('Registration', 'R-2', :today - 30, :today + 300),
				    ('Licence', 'L-1', :today - 300, :today + 50),
				    ('Fire NOC', 'F-1', :today - 400, :today - 5), ('Fire NOC', 'F-2', :today + 10, :today + 400)
				""").param("today", TODAY).update();

		var alerts = rows(dashboard.current(admin).get("expiries"));
		// R-1 is renewed by R-2, already in force; F-1 has ended and F-2 only starts later, so F-1 still alerts.
		assertThat(alerts).extracting(row -> row.get("kind") + ":" + row.get("what")).containsExactly(
			"Instrument calibration:S-1", "Licence:Fire NOC F-1", "RSO certificate:", "Instrument calibration:D-1",
			"TLD exchange:", "Licence:Licence L-1");
		assertThat(alerts.getFirst()).containsEntry("count", 2L);

		// Each kind follows its page: instruments and licences Compliance, staff Staff Management (Admin, TM).
		var technical = new SessionUser(viewer.id(), "technical", "Technical Manager", "TECHNICAL_MANAGER");
		var quality = new SessionUser(viewer.id(), "quality", "Quality Manager", "QUALITY_MANAGER");
		assertThat(rows(dashboard.current(technical).get("expiries"))).extracting(row -> row.get("kind"))
			.contains("RSO certificate", "TLD exchange", "Instrument calibration", "Licence");
		assertThat(rows(dashboard.current(quality).get("expiries"))).extracting(row -> row.get("kind"))
			.doesNotContain("RSO certificate", "TLD exchange").contains("Instrument calibration", "Licence");
		assertThat(rows(dashboard.current(viewer).get("expiries"))).extracting(row -> row.get("kind"))
			.doesNotContain("RSO certificate", "TLD exchange").contains("Instrument calibration", "Licence");
		assertThat(dashboard.current(engineer)).doesNotContainKey("expiries");
		assertThat(dashboard.current(accounts)).doesNotContainKey("expiries");

		// Many expired instruments don't crowd out the other kinds: each keeps its first eight and its full count.
		jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, serial_no, valid_until)
				SELECT 'Old meter ' || n, 'Meter', 'RTI', 'OLD-' || n, :today - 100 - n FROM generate_series(1, 30) n
				""").param("today", TODAY).update();
		var crowded = rows(dashboard.current(admin).get("expiries"));
		assertThat(crowded).filteredOn(row -> row.get("kind").equals("Instrument calibration")).hasSize(8)
			.allSatisfy(row -> assertThat(row).containsEntry("count", 32L));
		assertThat(crowded).extracting(row -> row.get("kind")).contains("RSO certificate", "TLD exchange", "Licence");
	}

	@Test
	void aQualityManagerCanBeGivenASignIn() {
		long qualityManager = jdbc.sql("SELECT id FROM role WHERE built_in AND base_role = 'QUALITY_MANAGER'")
			.query(Long.class).single();
		var saved = users.create(new UserAdminService.UserForm("Quality Lead", "quality.lead", qualityManager, true,
				PASSWORD + "-qm"), admin);
		assertThat(jdbc.sql("SELECT role FROM app_user WHERE id = :id").param("id", saved.get("id")).query(String.class).single())
			.isEqualTo("QUALITY_MANAGER");
	}

	private void report(String qaNo, String status, Long submittedBy) {
		jdbc.sql("""
				INSERT INTO qa_report (qa_no, modality, status, details, readings, overall, created_by_name, submitted_at, submitted_by)
				VALUES (:no, 'FIXED', :status, '{"customerName":"Review Hospital"}', '{}', 'PASS', 'Engineer',
				        CASE WHEN :status = 'SUBMITTED' THEN now() END, :by)
				""").param("no", qaNo).param("status", status)
			.param("by", submittedBy).update();
	}

	@Test
	void financeUsesExistingInvoiceBalanceAndCashCollections() {
		long client = invoiceClient("Accounts Hospital");
		var line = new InvoiceForm.Line("QA service", "998346", null, BigDecimal.ONE, new BigDecimal("1000"), BigDecimal.ZERO);
		var payment = new ReceiptForm(TODAY, new BigDecimal("300"), new BigDecimal("20"), "CASH", null, null);
		var form = new InvoiceForm(client, null, TODAY.minusDays(6), TODAY.minusDays(1), null, null, null,
			List.of(line), true, null, payment, BigDecimal.ZERO);
		long invoiceId = (long) invoices.create(form, accounts).get("id");
		var finance = map(dashboard.current(accounts).get("finance"));
		assertThat((BigDecimal) finance.get("outstanding")).isEqualByComparingTo("680");
		assertThat(finance).containsEntry("unpaidCount", 1L).containsEntry("overdueCount", 1L);
		assertThat(map(finance.get("paymentStatus"))).containsOnlyKeys("PART_PAID");
		assertThat(rows(finance.get("overdueInvoices"))).extracting(row -> row.get("id")).containsExactly(invoiceId);
		var chart = rows(dashboard.period(TODAY, TODAY, null, null, accounts).get("finance"));
		assertThat(chart).singleElement().satisfies(row -> {
			assertThat(row).containsEntry("kind", "collections");
			assertThat((BigDecimal) row.get("amount")).isEqualByComparingTo("300");
		});
	}

	private long book(long requestId) {
		return (long) scheduler.book(new BookingForm(requestId, null, null, null, null, null, TODAY), admin).get("id");
	}

	private static HttpResponse<String> read(HttpClient http, URI uri) throws Exception {
		return http.send(HttpRequest.newBuilder(uri).GET().build(), HttpResponse.BodyHandlers.ofString());
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> rows(Object value) {
		return (List<Map<String, Object>>) value;
	}

	@SuppressWarnings("unchecked")
	private static Map<String, Object> map(Object value) {
		return (Map<String, Object>) value;
	}
}
