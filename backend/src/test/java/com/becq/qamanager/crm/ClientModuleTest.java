package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.crm.client.ActivityForm;
import com.becq.qamanager.crm.client.ClientForm;
import com.becq.qamanager.crm.client.ClientImageService;
import com.becq.qamanager.crm.common.ApiException;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

class ClientModuleTest extends CrmIntegrationTest {

	private static final String GSTIN = "33AABCK1234F1Z6";

	@Autowired
	ClientImageService images;

	private static final byte[] PNG = { (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0 };

	/** A photo is stored as sent, replaced by the next one, and removed; its version follows each change. */
	@Test
	void hospitalPhotoIsSavedReplacedAndRemoved() {
		long id = client("KG Hospital");
		assertThat(clients.get(id, admin)).containsEntry("imageVersion", null);
		images.save(id, PNG, accounts);
		assertThat(images.image(id)).hasValueSatisfying(image -> {
			assertThat(image.contentType()).isEqualTo("image/png");
			assertThat(image.bytes()).isEqualTo(PNG);
		});
		assertThat(clients.get(id, admin).get("imageVersion")).isNotNull();
		byte[] jpeg = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 1, 2 };
		images.save(id, jpeg, admin);
		assertThat(images.image(id)).hasValueSatisfying(image -> assertThat(image.contentType()).isEqualTo("image/jpeg"));
		images.remove(id, admin);
		assertThat(images.image(id)).isEmpty();
		assertThat(clients.get(id, admin)).containsEntry("imageVersion", null);
	}

	@Test
	void onlyRealPhotosWithinTheLimitAreTaken() {
		long id = client("KG Hospital");
		assertThat(refused(() -> images.save(id, "<svg onload=alert(1)>".getBytes(), admin)).field()).isEqualTo("image");
		assertThat(refused(() -> images.save(id, new byte[0], admin)).field()).isEqualTo("image");
		byte[] huge = new byte[900_001];
		System.arraycopy(PNG, 0, huge, 0, PNG.length);
		assertThat(refused(() -> images.save(id, huge, admin))).hasMessageContaining("900 KB");
		assertThat(refused(() -> images.save(id, PNG, engineer)).status()).isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> images.save(id, PNG, viewer)).status()).isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> images.save(999, PNG, admin)).status()).isEqualTo(HttpStatus.NOT_FOUND);
		clients.deactivate(id, "Hospital closed", admin);
		assertThat(refused(() -> images.save(id, PNG, admin)).status()).isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(images.image(id)).isEmpty();
	}

	@Test
	void codesCountUp() {
		client("KG Hospital");
		long second = client("Sri Murugan Scans");
		assertThat(clients.get(second, admin)).containsEntry("clientCode", "CL-0002");
	}

	@Test
	void refusesSameNameAndGstinWhateverTheSpacing() {
		clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", GSTIN), admin);
		ApiException ex = refused(() -> clients.create(clientForm("  kg   HOSPITAL ", "Salem", "Tamil Nadu", GSTIN), admin));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex.field()).isEqualTo("name");
		assertThat(ex).hasMessageContaining("CL-0001");
	}

	@Test
	void withoutGstinTheCityDecides() {
		client("KG Hospital");
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", "coimbatore", "Tamil Nadu", null), admin)).status())
			.isEqualTo(HttpStatus.CONFLICT);
		clients.create(clientForm("KG Hospital", "Salem", "Tamil Nadu", null), admin);
		assertThat(count("client")).isEqualTo(2);
	}

	@Test
	void aClientDoesNotConflictWithItself() {
		long id = client("KG Hospital");
		clients.update(id, clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", GSTIN), admin);
		assertThat(clients.get(id, admin)).containsEntry("gstin", GSTIN);
	}

	@Test
	void gstinOfAnotherStateNamesThatState() {
		ApiException ex = refused(
				() -> clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", "32AABCK1234F1Z6"), admin));
		assertThat(ex.field()).isEqualTo("gstin");
		assertThat(ex).hasMessageContaining("Kerala");
	}

	@Test
	void requiredFields() {
		assertThat(refused(() -> clients.create(clientForm("KG", "Coimbatore", "Tamil Nadu", null), admin)).field())
			.isEqualTo("name");
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", " ", "Tamil Nadu", null), admin)).field())
			.isEqualTo("city");
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", "Coimbatore", "Atlantis", null), admin)).field())
			.isEqualTo("state");
	}

	@Test
	void accreditedNeedsNumberAndDate() {
		assertThat(refused(() -> clients.create(nabh(null, TODAY), admin)).field()).isEqualTo("nabhNo");
		assertThat(refused(() -> clients.create(nabh("H-1", null), admin)).field()).isEqualTo("nabhValidUntil");
		clients.create(nabh("H-1", TODAY), admin);
	}

	private static ClientForm nabh(String number, LocalDate until) {
		return new ClientForm("KG Hospital", "HOSPITAL", null, null, null, "Coimbatore", null, "Tamil Nadu", null, null,
				null, null, null, "ACCREDITED", number, until, TODAY.plusDays(75), List.of());
	}

	@Test
	void countsMachinesDueBeforeTheNabhAssessment() {
		long id = (long) clients.create(nabh("H-1", TODAY), admin).get("id");
		machine(id, "A1", null);
		machine(id, "A2", "2024-11-01");
		machine(id, "A3", "2026-11-01");
		assertThat(clients.get(id, admin)).containsEntry("nabhMachinesDue", 2L);
	}

	@Test
	void firstContactBecomesPrimary() {
		long id = (long) clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null,
				contact("Asha", false), contact("Bala", false)), admin).get("id");
		assertThat(primaryContacts(id)).containsExactly("Asha");

		clients.update(id, clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null, contact("Asha", false),
				contact("Bala", true)), admin);
		assertThat(primaryContacts(id)).containsExactly("Bala");
	}

	@Test
	void twoPrimaryContactsAreRefused() {
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null,
				contact("Asha", true), contact("Bala", true)), admin)).field()).isEqualTo("contacts");
		assertThat(count("client")).isZero();
	}

	private List<String> primaryContacts(long id) {
		return jdbc.sql("SELECT name FROM client_contact WHERE client_id = :id AND is_primary")
			.param("id", id)
			.query(String.class)
			.list();
	}

	@Test
	void deactivateNeedsAReasonAndCanBeUndone() {
		long id = client("KG Hospital");
		assertThat(refused(() -> clients.deactivate(id, "shut", admin)).field()).isEqualTo("reason");
		clients.deactivate(id, "Hospital closed", admin);
		assertThat(clients.get(id, admin)).containsEntry("active", false).containsEntry("inactiveReason", "Hospital closed");
		assertThat(refused(() -> machine(id, "A1", null)).field()).isEqualTo("clientId");
		clients.reactivate(id, admin);
		assertThat(clients.get(id, admin)).containsEntry("active", true);
		assertThat(jdbc.sql("SELECT action FROM crm_audit WHERE entity = 'CLIENT' ORDER BY id").query(String.class).list())
			.containsExactly("CREATE", "DEACTIVATE", "REACTIVATE");
	}

	/** Decision D2: open requests must be finished or cancelled first. */
	@Test
	void clientWithOpenRequestsCannotBeMadeInactive() {
		long id = client("KG Hospital");
		long request = request(id, machine(id, "A1", null));
		ApiException ex = refused(() -> clients.deactivate(id, "Hospital closed", admin));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex).hasMessageContaining("BRS/26/RN/0001");
		requests.cancel(request, "Client asked to postpone", admin);
		clients.deactivate(id, "Hospital closed", admin);
		assertThat(clients.get(id, admin)).containsEntry("active", false);
	}

	@Test
	void sameNameAndCityIsOneClientWithOrWithoutGstin() {
		client("Sri Murugan Scans");
		ApiException ex = refused(() -> clients.create(clientForm("Sri Murugan Scans", "Coimbatore", "Tamil Nadu",
				"33AABCK1234F1Z6"), admin));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex).hasMessageContaining("already registered as CL-0001");
		long salem = (long) clients.create(clientForm("Sri Murugan Scans", "Salem", "Tamil Nadu", "33AABCK1234F1Z6"), admin)
			.get("id");
		assertThat(refused(() -> clients.create(clientForm("Sri Murugan Scans", "Erode", "Tamil Nadu", "33AABCK1234F1Z6"),
				admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		clients.update(salem, clientForm("Sri Murugan Scans", "Salem", "Tamil Nadu", "33AABCK1234F1Z6"), admin);
	}

	@Test
	void notAccreditedClearsTheNabhDetails() {
		long id = (long) clients.create(nabh("H-1", TODAY), admin).get("id");
		clients.update(id, withNabh("APPLIED", "H-1", TODAY), admin);
		assertThat(clients.get(id, admin)).containsEntry("nabhNextAssessment", TODAY.plusDays(75).toString());
		clients.update(id, withNabh("NOT_ACCREDITED", "H-1", TODAY), admin);
		assertThat(clients.get(id, admin)).containsEntry("nabhNo", null)
			.containsEntry("nabhValidUntil", null)
			.containsEntry("nabhNextAssessment", null)
			.doesNotContainKey("nabhMachinesDue");
	}

	private static ClientForm withNabh(String status, String number, LocalDate until) {
		return new ClientForm("KG Hospital", "HOSPITAL", null, null, null, "Coimbatore", null, "Tamil Nadu", null, null,
				null, null, null, status, number, until, TODAY.plusDays(75), List.of());
	}

	@Test
	@SuppressWarnings("unchecked")
	void contactsKeepTheirIds() {
		long id = (long) clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null, contact("Asha", true),
				contact("Bala", false)), admin).get("id");
		List<Map<String, Object>> before = (List<Map<String, Object>>) clients.get(id, admin).get("contacts");
		long asha = (long) before.get(0).get("id");
		long bala = (long) before.get(1).get("id");
		clients.update(id, clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null,
				new ClientForm.Contact("Asha", null, null, null, false, asha), new ClientForm.Contact("Bala", null, null, null, true, bala)),
				admin);
		List<Map<String, Object>> after = (List<Map<String, Object>>) clients.get(id, admin).get("contacts");
		assertThat(after).extracting(row -> row.get("id")).containsExactly(bala, asha);
		assertThat(after.getFirst()).containsEntry("isPrimary", true);

		clients.update(id, clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null,
				new ClientForm.Contact("Asha", null, null, null, true, asha), contact("Chitra", false)), admin);
		List<Map<String, Object>> last = (List<Map<String, Object>>) clients.get(id, admin).get("contacts");
		assertThat(last).extracting(row -> row.get("name")).containsExactly("Asha", "Chitra");
		assertThat(last.getFirst()).containsEntry("id", asha);
		assertThat((long) last.get(1).get("id")).isNotIn(asha, bala);
	}

	@Test
	void pagePastTheEndKeepsTheTotal() {
		client("KG Hospital");
		Map<String, Object> page = clients.list(null, null, null, null, null, 2);
		assertThat(items(page)).isEmpty();
		assertThat(page).containsEntry("total", 1L).containsEntry("page", 2).containsEntry("pageSize", 50);
	}

	@Test
	void onlyAdminAndAccountsExportClients() {
		client("KG Hospital");
		for (var user : List.of(engineer, viewer)) {
			assertThat(refused(() -> clients.exportCsv(null, null, null, null, null, user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
		}
		assertThat(clients.exportCsv(null, null, null, null, null, accounts)).contains("KG Hospital");
	}

	/** The client list shows the primary contact's name, mobile and mail, and the licensee (RSO name). */
	@Test
	void listShowsThePrimaryContact() {
		clients.create(clientForm("KG Hospital", "Coimbatore", "Tamil Nadu", null,
				new ClientForm.Contact("Asha", null, "9000000001", "asha@example.com", true, null), contact("Bala", false)), admin);
		client("Sri Murugan Scans");
		List<Map<String, Object>> rows = items(clients.list(null, null, null, null, null, 1));
		assertThat(rows).hasSize(2);
		assertThat(rows.getFirst()).containsEntry("name", "KG Hospital")
			.containsEntry("contactName", "Asha")
			.containsEntry("contactPhone", "9000000001")
			.containsEntry("contactEmail", "asha@example.com")
			.containsKey("rsoName");
		assertThat(rows.getLast()).containsEntry("contactName", null);
		assertThat(clients.exportCsv(null, null, null, null, null, admin)).contains("\"Licensee\",\"Contact person\"");
	}

	@Test
	void misspeltNameSuggestsTheClient() {
		client("KG Hospital");
		assertThat(clients.similar("KG Hosptal")).extracting(row -> row.get("name")).containsExactly("KG Hospital");
		assertThat(clients.similar("Zebra")).isEmpty();
	}

	@Test
	void healthFollowsTheWorstMachine() {
		long red = client("Red Hospital");
		machine(red, "R1", "2024-11-22");
		machine(red, "R2", "2026-11-22");
		long amber = client("Amber Hospital");
		machine(amber, "A1", null);
		long green = client("Green Hospital");
		machine(green, "G1", "2026-11-22");
		client("Empty Hospital");

		Map<String, Object> page = clients.list(null, null, null, true, null, 1);
		assertThat(items(page)).extracting(row -> row.get("health")).containsExactly("AMBER", "NONE", "GREEN", "RED");
		assertThat(page).containsEntry("total", 4L);
		assertThat(items(clients.list(null, null, null, null, "RED", 1))).extracting(row -> row.get("name"))
			.containsExactly("Red Hospital");
		assertThat(items(clients.list(null, null, null, null, null, 1)).getLast())
			.containsEntry("machines", 2L)
			.containsEntry("earliestDue", "2026-11-21")
			.containsEntry("earliestStatus", "OVERDUE");
	}

	@Test
	void searchTreatsWildcardsAsText() {
		client("KG Hospital");
		assertThat(items(clients.list("hosp", null, null, null, null, 1))).hasSize(1);
		assertThat(items(clients.list("%", null, null, null, null, 1))).isEmpty();
	}

	@Test
	void csvCannotCarryAFormula() {
		client("=HYPERLINK(\"x\")");
		String csv = clients.exportCsv(null, null, null, null, null, admin);
		assertThat(csv).startsWith("﻿\"Client code\"").contains("\"'=HYPERLINK(\"\"x\"\")\"");
	}

	@Test
	void timelineIsNewestFirst() {
		long id = client("KG Hospital");
		request(id, machine(id, "A1", null));
		List<Map<String, Object>> events = events(id);
		assertThat(events).extracting(row -> row.get("type"))
			.containsExactlyInAnyOrder("REQUEST_RAISED", "MACHINE_ADDED", "CLIENT_ADDED");
		assertThat(events).extracting(row -> (String) row.get("day")).isSortedAccordingTo((a, b) -> b.compareTo(a));
		assertThat(refused(() -> timelines.timeline(999)).status()).isEqualTo(HttpStatus.NOT_FOUND);
	}

	/** Calls, meetings and notes go on the timeline; follow-ups are planned until marked done. */
	@Test
	void activitiesAreLoggedAndFollowUpsDone() {
		long id = client("KG Hospital");
		long call = timelines.addActivity(id, new ActivityForm("CALL", TODAY, "Asked for the January slot", null, false), engineer);
		long visit = timelines.addActivity(id, new ActivityForm("MEETING", TODAY.plusDays(5), "Meet the RSO", null, true), accounts);
		assertThat(events(id)).filteredOn(row -> "ACTIVITY".equals(row.get("type")))
			.extracting(row -> row.get("activityId"), row -> row.get("detail"), row -> row.get("planned"), row -> row.get("by"))
			.containsExactly(org.assertj.core.groups.Tuple.tuple(visit, "MEETING", true, "accounts"),
					org.assertj.core.groups.Tuple.tuple(call, "CALL", false, "engineer"));
		timelines.markDone(id, visit, admin);
		assertThat(events(id)).filteredOn(row -> Long.valueOf(visit).equals(row.get("activityId")))
			.singleElement()
			.satisfies(row -> assertThat(row).containsEntry("planned", false));
		assertThat(refused(() -> timelines.markDone(id, visit, admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("CALL", TODAY, "Hello", null, false), viewer)).status())
			.isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("CALL", TODAY.plusDays(1), "Hello", null, false),
				admin)).field()).isEqualTo("date");
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("CALL", TODAY.minusDays(1), "Hello", null, true),
				admin)).field()).isEqualTo("date");
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("NOTE", TODAY, "Hello", null, true), admin)).field())
			.isEqualTo("kind");
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("PARTY", TODAY, "Hello", null, false), admin)).field())
			.isEqualTo("kind");
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm(null, TODAY, "Hello", null, false), admin)).field())
			.isEqualTo("kind");
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("CALL", TODAY, " ", null, false), admin)).field())
			.isEqualTo("body");
		long other = machine(client("Sri Murugan Scans"), "B1", null);
		assertThat(refused(() -> timelines.addActivity(id, new ActivityForm("NOTE", TODAY, "Room locked", other, false), admin))
			.field()).isEqualTo("equipmentId");
	}

	/** A machine whose QA fell due and was not done shows why, as soon as someone writes the reason down. */
	@Test
	void overdueQaShowsTheReasonGiven() {
		long id = client("KG Hospital");
		long machine = machine(id, "A1", "2024-11-22");
		Map<String, Object> due = events(id).stream().filter(row -> "QA_DUE".equals(row.get("type"))).findFirst().orElseThrow();
		assertThat(due).containsEntry("day", "2026-11-21").containsEntry("planned", false).containsEntry("reason", null);
		timelines.addActivity(id, new ActivityForm("NOTE", TODAY, "Room under renovation; hospital asked for 10 Dec", machine, false),
				engineer);
		assertThat(events(id)).filteredOn(row -> "QA_DUE".equals(row.get("type")))
			.singleElement()
			.satisfies(row -> assertThat(row).containsEntry("reason", "Room under renovation; hospital asked for 10 Dec"));
		long requestId = request(id, machine);
		requests.markScheduled(requestId, TODAY.plusDays(4), "Ravi", admin);
		assertThat(events(id)).filteredOn(row -> "VISIT".equals(row.get("type")))
			.singleElement()
			.satisfies(row -> assertThat(row).containsEntry("planned", true).containsEntry("detail", "Ravi"));
		assertThat(events(id)).filteredOn(row -> "QA_DUE".equals(row.get("type")))
			.singleElement()
			.satisfies(row -> assertThat(row).containsEntry("requestId", requestId));
	}

	@Test
	void onlyAdminAndAccountsMayEditAndSeeMoney() {
		long id = client("KG Hospital");
		for (var user : List.of(engineer, viewer)) {
			assertThat(refused(() -> clients.create(clientForm("New One", "Salem", "Tamil Nadu", null), user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
			assertThat(refused(() -> clients.deactivate(id, "Hospital closed", user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
			assertThat(clients.get(id, user)).doesNotContainKey("outstanding");
		}
		assertThat(clients.get(id, accounts)).containsKey("outstanding");
	}
}
