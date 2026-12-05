package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.crm.client.OutstandingProvider;
import com.becq.qamanager.crm.common.CrmLookupService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Uses the CRM modules the way each other module will. If this fails, another team's work would break. */
@Import(ModuleContractTest.Accounts.class)
class ModuleContractTest extends CrmIntegrationTest {

	private static final LocalDate TESTED = LocalDate.of(2026, 11, 22);

	/** What the Accounts module will add. */
	@TestConfiguration
	static class Accounts {

		@Bean
		OutstandingProvider outstanding() {
			return clientId -> Optional.of(new BigDecimal("12500.50"));
		}
	}

	@Autowired
	CrmLookupService lookups;

	@Autowired
	PlatformTransactionManager transactions;

	@AfterEach
	void restoreSettings() {
		jdbc.sql("UPDATE app_setting SET value = '60' WHERE key = 'due_soon_days'").update();
		jdbc.sql("UPDATE app_setting SET value = '24' WHERE key = 'qa_frequency_months'").update();
		jdbc.sql("UPDATE app_setting SET value = '' WHERE key = 'public_base_url'").update();
	}

	@Test
	void aSettingThatIsNotANumberFallsBack() {
		jdbc.sql("UPDATE app_setting SET value = 'sixty' WHERE key = 'due_soon_days'").update();
		jdbc.sql("UPDATE app_setting SET value = ' 12 ' WHERE key = 'qa_frequency_months'").update();
		assertThat(lookups.settings()).containsEntry("dueSoonDays", 60).containsEntry("qaFrequencyMonths", 12);
		jdbc.sql("UPDATE app_setting SET value = '0' WHERE key = 'qa_frequency_months'").update();
		assertThat(lookups.settings()).containsEntry("qaFrequencyMonths", 24);
		assertThat(lookups.summary()).containsKey("overdue");
	}

	@Test
	void qrLinksUseThePublicAddressWhenSet() {
		assertThat(lookups.settings()).containsEntry("publicBaseUrl", null);
		jdbc.sql("UPDATE app_setting SET value = 'https://qa.example.com/' WHERE key = 'public_base_url'").update();
		assertThat(lookups.settings()).containsEntry("publicBaseUrl", "https://qa.example.com");
		jdbc.sql("UPDATE app_setting SET value = 'javascript:alert(1)' WHERE key = 'public_base_url'").update();
		assertThat(lookups.settings()).containsEntry("publicBaseUrl", null);
	}

	@Test
	void theWholeJourneyAcrossModules() {
		// Office
		long client = client("KG Hospital");
		long first = machine(client, "A1", "2024-11-22");
		long second = machine(client, "A2", null);
		assertThat(lookups.summary()).containsEntry("overdue", 1L).containsEntry("noQa", 1L);
		long id = (long) requests.createBulk(List.of(first, second), "Due", accounts).getFirst().get("id");

		// Scheduler
		assertThat(items(requests.list("NEW", null, null, null, null, null, false))).extracting(row -> row.get("id")).containsExactly(id);
		requests.markScheduled(id, TODAY, "Ravi", admin);
		assertThat(items(requests.list("NEW", null, null, null, null, null, false))).isEmpty();

		// QA & Reports: one machine is tested, the other could not be
		requests.markItemInProgress(id, first, engineer);
		authorise(id, first, "TC-1");
		requests.markNotTested(id, itemId(id, 1), "Room under renovation", admin);

		// Accounts and Client Feedback pick it up
		assertThat(items(requests.list("COMPLETED", null, null, null, null, null, false))).extracting(row -> row.get("id"))
			.containsExactly(id);
		// Dashboard and Compliance see the new validity
		assertThat(lookups.summary()).containsEntry("overdue", 0L).containsEntry("openRequests", 0L);
		assertThat(equipment.get(first)).containsEntry("dueStatus", "VALID").containsEntry("nextDueDate", "2028-11-21");
		assertThat(equipment.get(second)).containsEntry("dueStatus", "NO_QA");
		// The untested machine can be requested again
		assertThat(requestStatus(request(client, second))).isEqualTo("NEW");
		assertThat(events(client)).extracting(row -> row.get("type"))
			.contains("REQUEST_COMPLETED", "REPORT_ISSUED");
	}

	private void authorise(long requestId, long machineId, String ulr) {
		new TransactionTemplate(transactions).executeWithoutResult(status -> {
			equipment.applyQaResult(machineId, TESTED, "PASS", engineer);
			requests.markItemReportIssued(requestId, machineId, ulr, TODAY, engineer);
		});
	}

	@Test
	void hooksRollBackTogetherWithTheCallersTransaction() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", "2024-11-22");
		long id = request(client, machine);
		new TransactionTemplate(transactions).executeWithoutResult(status -> {
			equipment.applyQaResult(machine, TESTED, "PASS", engineer);
			requests.markItemReportIssued(id, machine, "TC-1", TODAY, engineer);
			// The QA module fails after calling us
			status.setRollbackOnly();
		});
		assertThat(requestStatus(id)).isEqualTo("NEW");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2024-11-22");
		assertThat(count("crm_audit WHERE action IN ('STATUS', 'ITEM', 'QA_RESULT')")).isZero();
	}

	@Test
	void schedulerCannotReviveOrHijackAClosedRequest() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		authorise(id, machine, "TC-1");
		assertThat(refused(() -> requests.markScheduled(id, TODAY, "Ravi", admin))).hasMessageContaining("completed");
		assertThat(refused(() -> requests.markUnscheduled(id, admin))).hasMessageContaining("completed");
		assertThat(refused(() -> requests.markItemReportIssued(id, machine, "TC-2", TODAY, engineer)))
			.hasMessageContaining("already completed");
	}

	@Test
	void hooksRefuseMachinesOutsideTheRequest() {
		long client = client("KG Hospital");
		long id = request(client, machine(client, "A1", null));
		long other = machine(client, "A2", null);
		assertThat(refused(() -> requests.markItemInProgress(id, other, engineer))).hasMessageContaining("not in the request");
		assertThat(refused(() -> requests.markScheduled(999, TODAY, "Ravi", admin))).hasMessageContaining("not found");
	}

	@Test
	void accountsPlugsInOutstandingAndOnlyAdminSeesIt() {
		long id = client("KG Hospital");
		assertThat(clients.get(id, admin)).containsEntry("outstanding", new BigDecimal("12500.50"));
		assertThat(clients.get(id, accounts)).doesNotContainKey("outstanding").containsEntry("stateCode", "33");
		assertThat(clients.get(id, engineer)).doesNotContainKey("outstanding");
		assertThat(clients.get(id, viewer)).doesNotContainKey("outstanding");
	}

	@Test
	void settingsTakeEffectAtOnce() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", "2025-01-16");
		assertThat(equipment.get(machine)).containsEntry("dueStatus", "DUE_SOON");
		jdbc.sql("UPDATE app_setting SET value = '30' WHERE key = 'due_soon_days'").update();
		jdbc.sql("UPDATE app_setting SET value = '12' WHERE key = 'qa_frequency_months'").update();
		assertThat(equipment.get(machine)).containsEntry("dueStatus", "VALID");
		assertThat(lookups.settings()).containsEntry("qaFrequencyMonths", 12).containsEntry("dueSoonDays", 30);
	}

	@Test
	void readersFindTheFieldsTheyWerePromised() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		// QA & Reports, Password Management, Compliance
		assertThat(equipment.get(machine)).containsKeys("clientName", "modality", "make", "model", "serialNo", "tubeSerial",
				"maxKvp", "maxMa", "ratedContinuousMa", "room", "aerbEquipmentId", "aerbStatus", "licenceRegNo",
				"eloraInstituteId", "dueStatus");
		assertThat(clients.get(client, viewer)).containsKeys("address", "contacts", "gstin", "rsoName", "rsoApprovalNo",
				"nabhStatus", "nabhNo", "nabhValidUntil");
		// Scheduler
		assertThat(requests.get(id)).containsKeys("clientName", "address", "city", "contactName", "contactPhone", "priority",
				"visitDate", "engineer");
		// Dashboard
		assertThat(lookups.summary()).containsOnlyKeys("activeClients", "unitsInService", "overdue", "dueSoon", "noQa",
				"openRequests", "stuckRequests");
		Map<String, Object> due = items(equipment.due(null, null, null, null, null)).getFirst();
		assertThat(due).containsKeys("clientName", "modality", "serialNo", "nextDueDate", "dueStatus", "daysLeft", "openRequest");
	}
}
