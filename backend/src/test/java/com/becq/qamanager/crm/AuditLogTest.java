package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.settings.ActivityLog;
import com.becq.qamanager.settings.AuditLogService;
import com.becq.qamanager.settings.AuditLogService.Entry;
import com.becq.qamanager.settings.AuditLogService.Filter;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;

/** The audit log is one list of every module's log, narrowed by its filters, and exported as narrowed. */
class AuditLogTest extends CrmIntegrationTest {

	@Autowired
	AuditLogService audit;

	@Autowired
	ActivityLog activity;

	@Test
	void everyFilterNarrowsTheLogAndItsExport() {
		long hospital = client("KG Hospital");
		machine(hospital, "A1", null);
		activity.record(engineer, "=Added something");
		LocalDate today = LocalDate.now(ZoneId.of("Asia/Kolkata"));

		List<Entry> clients = entries(new Filter(null, null, "Clients", "Create", "client #" + hospital, today, today));
		assertThat(clients).singleElement().satisfies(e -> assertThat(e.record()).isEqualTo("Client #" + hospital));
		assertThat(entries(new Filter(null, engineer.name(), "Equipment", null, null, null, null))).isEmpty();
		assertThat(entries(new Filter("something", engineer.name(), "Settings & staff", null, null, null, null))).hasSize(1);
		assertThat(entries(new Filter(null, null, null, null, "client #" + hospital, null, today.minusDays(1)))).isEmpty();
		assertThat(entries(new Filter(null, null, null, null, "client #" + hospital, today.plusDays(1), null))).isEmpty();
		assertThat(((Map<?, ?>) audit.options(admin).get("actions")).keySet().toString()).contains("Clients", "Equipment");

		String csv = audit.export(admin, new Filter("something", engineer.name(), null, null, null, null, null));
		assertThat(csv.lines()).hasSize(2);
		assertThat(csv).contains("\"'=Added something\"");
		assertThat(entries(new Filter("exported", null, null, null, null, today, today))).isNotEmpty();
	}

	@Test
	void onlyAnAdministratorReadsOrExportsIt() {
		Filter all = new Filter(null, null, null, null, null, null, null);
		assertThatThrownBy(() -> audit.list(accounts, all, 0, 50)).isInstanceOf(RuntimeException.class);
		assertThatThrownBy(() -> audit.options(accounts)).isInstanceOf(RuntimeException.class);
		assertThatThrownBy(() -> audit.export(accounts, all)).isInstanceOf(RuntimeException.class);
	}

	@SuppressWarnings("unchecked")
	private List<Entry> entries(Filter filter) {
		return (List<Entry>) audit.list(admin, filter, 0, 200).get("items");
	}
}
