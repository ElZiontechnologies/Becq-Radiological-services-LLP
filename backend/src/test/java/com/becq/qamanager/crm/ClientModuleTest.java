package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.crm.client.ActivityForm;
import com.becq.qamanager.crm.client.ClientCategories;
import com.becq.qamanager.crm.client.ClientForm;
import com.becq.qamanager.crm.client.ClientImportService;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.scheduler.BookingForm;
import com.becq.qamanager.scheduler.EngineerForm;
import com.becq.qamanager.scheduler.SchedulerService;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

class ClientModuleTest extends CrmIntegrationTest {

	private static final String GSTIN = "33AABCK1234F1Z6";

	@Test
	void theOfficeCanAddItsOwnFolder() {
		jdbc.sql("DELETE FROM client_folder WHERE name = 'Veterinary'").update();
		String code = (String) clients.addFolder("  Veterinary ", admin).get("code");
		assertThat(clients.folders(admin)).anySatisfy((f) -> assertThat(f).containsEntry("code", code).containsEntry("name", "Veterinary"));
		assertThatThrownBy(() -> clients.addFolder("veterinary", admin)).hasMessageContaining("already");
		assertThatThrownBy(() -> clients.addFolder("Another", viewer)).isInstanceOf(RuntimeException.class);
		jdbc.sql("DELETE FROM client_folder WHERE code = :code").param("code", code).update();
	}

	@Autowired
	ClientCategories categories;

	@Test
	void theNameSuggestsACategoryAndOnlyAnAdminChangesTheWords() {
		// Hospital is a type already, so it is filled; Dental is not, so it is suggested without a type.
		assertThat(categories.suggest("KG Hospital")).extracting(ClientCategories.Suggestion::folderCode).isEqualTo("HOSPITAL");
		assertThat(categories.suggest("Smile Dental Clinic"))
			.extracting(ClientCategories.Suggestion::category, ClientCategories.Suggestion::folderCode)
			.containsExactly("Dental", null);
		assertThat(categories.suggest("Sri Murugan Care")).isNull();

		Map<String, Object> row = categories.list().stream().filter(c -> "Dental".equals(c.get("name"))).findFirst().orElseThrow();
		long dental = (long) row.get("id");
		@SuppressWarnings("unchecked")
		List<String> before = List.copyOf((List<String>) row.get("words"));
		assertThatThrownBy(() -> categories.update(dental, "DENTAL_CLINIC", List.of("dental"), viewer))
			.isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> categories.update(dental, "", List.of("hospital"), admin)).hasMessageContaining("Hospital");
		categories.update(dental, "DENTAL_CLINIC", List.of("Dental", " smile  care "), admin);
		assertThat(categories.suggest("Kumar Smile Care")).extracting(ClientCategories.Suggestion::folderCode)
			.isEqualTo("DENTAL_CLINIC");
		categories.update(dental, "", before, admin);
	}

	@Test
	void everyClientGetsTheNextSerialNoAndKeepsIt() {
		long first = client("KG Hospital");
		long second = client("Sri Murugan Scans");
		int no = (int) clients.get(first, admin).get("serialNo");
		assertThat(clients.get(second, admin)).containsEntry("serialNo", no + 1);
		// A deleted client's number is not given again.
		jdbc.sql("DELETE FROM client WHERE id = :id").param("id", second).update();
		assertThat(clients.get(client("Third Clinic"), admin)).containsEntry("serialNo", no + 2);
		assertThat((List<?>) clients.list(null, null, null, null, null, 1).get("items")).extracting("serialNo")
			.isSorted();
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
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", "Coimbatore", "Atlantis", null), admin)).field())
			.isEqualTo("state");
	}

	@Test
	void namesAndAddressesRefuseSymbolsThatAreMistakes() {
		assertThat(refused(() -> clients.create(clientForm("Testtt9427++__**/**/*", "Coimbatore", "Tamil Nadu", null), admin)).field())
			.isEqualTo("name");
		assertThat(refused(() -> clients.create(clientForm("KG Hospital", "cbe_)___", "Tamil Nadu", null), admin)).field())
			.isEqualTo("city");
		assertThat(refused(() -> clients.create(withPlace("KG Hospital", "No 4 **", "Annur"), admin)).field())
			.isEqualTo("address");
		assertThat(refused(() -> clients.create(withPlace("KG Hospital", "No 4, Main Rd", "An<nur>"), admin)).field())
			.isEqualTo("district");
	}

	@Test
	void realNamesAndAddressesAreAccepted() {
		clients.create(withPlace("M/s. St. John's Hospital & Research (P) Ltd. - Unit 2", "No. 12/3, 2nd Street; Opp. Bus Stand\nGandhi Nagar #4: Block-B",
				"Coimbatore (North)"), admin);
		clients.create(withPlace("அன்னை கிளினிக்", "காந்தி நகர், 2வது தெரு", "கோயம்புத்தூர்"), admin);
	}

	private static ClientForm withPlace(String name, String address, String district) {
		return new ClientForm(name, "HOSPITAL", null, null, address, "Coimbatore", district, "Tamil Nadu", null, null, null, null,
				null, null, null, null, null, List.of());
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
		assertThat(items(page)).extracting(row -> row.get("health")).containsExactly("RED", "AMBER", "GREEN", "NONE");
		assertThat(page).containsEntry("total", 4L);
		assertThat(items(clients.list(null, null, null, null, "RED", 1))).extracting(row -> row.get("name"))
			.containsExactly("Red Hospital");
		assertThat(items(clients.list(null, null, null, null, null, 1)).getFirst())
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
		// The form no longer accepts such a name, but a client saved before that rule can still carry one.
		long id = client("KG Hospital");
		jdbc.sql("UPDATE client SET name = '=HYPERLINK(\"x\")' WHERE id = :id").param("id", id).update();
		String csv = clients.exportCsv(null, null, null, null, null, admin);
		assertThat(csv).startsWith("﻿\"S.No\",\"Client code\"").contains("\"'=HYPERLINK(\"\"x\"\")\"");
	}

	@Autowired
	SchedulerService scheduler;

	@Autowired
	ClientImportService imports;

	/** Delete asks for the exact name and never removes a client that has machines or requests. */
	@Test
	void deleteNeedsTheNameAndAnEmptyClient() {
		long empty = (long) clients.create(clientForm("Typo Hospital", "Salem", "Tamil Nadu", null, contact("Asha", true)), admin).get("id");
		timelines.addActivity(empty, new ActivityForm("NOTE", TODAY, "Added by mistake", null, false), admin);
		assertThat(refused(() -> clients.delete(empty, "Typo hospital", admin)).field()).isEqualTo("confirm");
		assertThat(refused(() -> clients.delete(empty, "Typo Hospital", viewer)).status()).isEqualTo(HttpStatus.FORBIDDEN);
		long busy = client("KG Hospital");
		machine(busy, "A1", null);
		assertThat(refused(() -> clients.delete(busy, "KG Hospital", admin))).hasMessageContaining("1 machine and 0 requests");
		clients.delete(empty, " Typo Hospital ", accounts);
		assertThat(refused(() -> clients.get(empty, admin)).status()).isEqualTo(HttpStatus.NOT_FOUND);
		assertThat(jdbc.sql("SELECT count(*) FROM client_contact WHERE client_id = :id").param("id", empty).query(Long.class).single()).isZero();
		assertThat(jdbc.sql("SELECT count(*) FROM client_activity WHERE client_id = :id").param("id", empty).query(Long.class).single()).isZero();
		assertThat(jdbc.sql("SELECT details ->> 'name' FROM crm_audit WHERE action = 'DELETE' AND entity_id = :id").param("id", empty)
			.query(String.class).single()).isEqualTo("Typo Hospital");
		assertThat(clients.get(busy, admin)).containsEntry("name", "KG Hospital");
	}

	/** Import checks every row with the form's own rules, saves nothing on a dry run and only good rows otherwise. */
	@Test
	void clientsImportFromExcelRows() {
		client("KG Hospital");
		List<Map<String, String>> rows = List.of(
				Map.of("Hospital Name", "Kovai Care", "Type", "Diagnostic centre", "City", "Coimbatore", "State", "Tamil Nadu", "Pincode", "641004",
						"Licensee", "Dr Rao", "Contact Person", "Anitha", "Con. per. Mobile No.", "9843012345", "Ins. eLORA No.", "TN-1"),
				Map.of("Hospital Name", "KG Hospital", "City", "Coimbatore", "State", "Tamil Nadu"),
				Map.of("Hospital Name", "Bad Gst", "City", "Salem", "State", "Tamil Nadu", "GSTIN", GSTIN.replace('6', '7')),
				Map.of("Hospital Name", "Kovai Care", "City", "Coimbatore", "State", "Tamil Nadu"),
				Map.of("Hospital Name", "No State Clinic", "City", "Erode"),
				Map.of("Hospital Name", "Odd Type", "Type", "Casino", "City", "Erode", "State", "Tamil Nadu"));
		Map<String, Object> dry = imports.importRows(rows, true, accounts);
		assertThat(dry).containsEntry("valid", 2).containsEntry("invalid", 4).containsEntry("imported", 0);
		assertThat(items(clients.list(null, null, null, null, null, 1))).hasSize(1);
		Map<String, Object> real = imports.importRows(rows, false, accounts);
		assertThat(real).containsEntry("imported", 2);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> results = (List<Map<String, Object>>) real.get("rows");
		assertThat(results).extracting(r -> r.get("ok")).containsExactly(true, false, false, false, true, false);
		assertThat((String) results.get(1).get("error")).contains("already registered");
		assertThat((String) results.get(3).get("error")).contains("twice in the file");
		assertThat((String) results.get(5).get("error")).contains("not a client type");
		Map<String, Object> saved = items(clients.list("kovai", null, null, null, null, 1)).getFirst();
		assertThat(saved).containsEntry("type", "DIAGNOSTIC_CENTRE").containsEntry("pin", "641004").containsEntry("rsoName", "Dr Rao")
			.containsEntry("eloraInstituteId", "TN-1").containsEntry("contactName", "Anitha").containsEntry("contactPhone", "9843012345");
		assertThat(refused(() -> imports.importRows(rows, true, engineer)).status()).isEqualTo(HttpStatus.FORBIDDEN);
	}

	/** City and State may be missing, in a file and on the form; the GSTIN tells the state. */
	@Test
	@SuppressWarnings("unchecked")
	void importTakesClientsWithoutCityOrState() {
		Map<String, Object> first = imports.importRows(List.of(Map.of("name", "Plain Hospital"), Map.of("name", "Gst Hospital", "gstin", GSTIN),
				Map.of("name", "Plain Hospital"), Map.of("name", "Odd State Hospital", "state", "Atlantis")), false, admin);
		assertThat((List<Map<String, Object>>) first.get("rows")).extracting(r -> r.get("ok")).containsExactly(true, true, false, false);
		Map<String, Object> plain = items(clients.list("plain", null, null, null, null, 1)).getFirst();
		long id = ((Number) plain.get("id")).longValue();
		assertThat(clients.get(id, admin)).containsEntry("city", "").containsEntry("state", "");
		assertThat(items(clients.list("gst hospital", null, null, null, null, 1)).getFirst()).containsEntry("state", "Tamil Nadu");

		// A later file that has the city finds the same client and fills it in, instead of adding it again.
		Map<String, Object> second = imports.importRows(List.of(Map.of("name", "Plain Hospital", "city", "Salem", "state", "TN", "_mode", "update")),
				false, admin);
		assertThat(second).containsEntry("updated", 1).containsEntry("imported", 0);
		assertThat(clients.get(id, admin)).containsEntry("city", "Salem").containsEntry("state", "Tamil Nadu");

		// Two hospitals with one name: a row without a city can't tell which is meant.
		clients.create(clientForm("Plain Hospital", "Erode", "Tamil Nadu", null), admin);
		Map<String, Object> unclear = imports.importRows(List.of(Map.of("name", "Plain Hospital")), true, admin);
		assertThat((String) ((List<Map<String, Object>>) unclear.get("rows")).getFirst().get("error")).contains("Add the City");

		long form = (long) clients.create(clientForm("Form Hospital", null, null, null), admin).get("id");
		assertThat(clients.get(form, admin)).containsEntry("city", "").containsEntry("state", "");
		clients.update(form, clientForm("Form Hospital", " ", "", null), admin);
	}

	/** A file without City and State: the PIN tells them, else the last place the address names; nothing sure stays blank. */
	@Test
	@SuppressWarnings("unchecked")
	void importFindsCityAndStateFromTheAddress() {
		jdbc.sql("""
				INSERT INTO pin_code (pin, office, district, state) VALUES ('686611', 'a', 'Kottayam', 'Kerala'), ('636001', 'a', 'Salem', 'Tamil Nadu'),
				('638001', 'a', 'Erode', 'Tamil Nadu'), ('826001', 'a', 'Hamirpur', 'Uttar Pradesh'), ('177001', 'a', 'Hamirpur', 'Himachal Pradesh'),
				('388001', 'a', 'Anand', 'Gujarat')""").update();
		List<Map<String, String>> rows = List.of(
				Map.of("name", "Pin Clinic", "address", "Near South Indian bank, Kallara", "pin", "686611"),
				Map.of("name", "Pin In Address", "address", "5 Main Rd, 686 611"),
				Map.of("name", "Words Clinic", "address", "12 Salem Main Road, Erode, Phone 9446423325"),
				Map.of("name", "Alias Clinic", "address", "MG Road, Cochin"),
				Map.of("name", "State Only", "address", "Some village, Tamilnadu"),
				Map.of("name", "Two Hamirpurs", "address", "Station Road, Hamirpur"),
				Map.of("name", "Which Hamirpur", "address", "Hamirpur, Himachal Pradesh"),
				Map.of("name", "Person Name", "address", "Dr Anand, 4th floor"),
				Map.of("name", "Own City", "address", "Kallara", "pin", "686611", "city", "Vaikom"),
				Map.of("name", "Wrong Pin", "address", "Erode", "pin", "686611", "state", "Tamil Nadu"),
				Map.of("name", "Bank Clinic", "address", "Above Punjab National Bank"));
		List<Map<String, Object>> dry = (List<Map<String, Object>>) imports.importRows(rows, true, admin).get("rows");
		assertThat(dry.getFirst()).containsEntry("city", "Kottayam").containsEntry("state", "Kerala");
		assertThat(imports.importRows(rows, false, admin)).containsEntry("imported", rows.size());
		assertThat(items(clients.list(null, null, null, null, null, 1)))
			.extracting(c -> c.get("name") + ": " + c.get("city") + ", " + c.get("state"))
			.containsExactlyInAnyOrder("Pin Clinic: Kottayam, Kerala", "Pin In Address: Kottayam, Kerala", "Words Clinic: Erode, Tamil Nadu",
					"Alias Clinic: Kochi, Kerala", "State Only: , Tamil Nadu", "Two Hamirpurs: , ", "Which Hamirpur: Hamirpur, Himachal Pradesh",
					"Person Name: , ", "Own City: Vaikom, Kerala", "Wrong Pin: Erode, Tamil Nadu", "Bank Clinic: , ");

		// A client already there without them gets them when the same file is imported again with Update; a city it has stays.
		clients.create(clientForm("Old Clinic", null, null, null), admin);
		clients.create(clientForm("Set Clinic", "Vaikom", "Kerala", null), admin);
		imports.importRows(List.of(Map.of("name", "Old Clinic", "pin", "686611", "_mode", "update"),
				Map.of("name", "Set Clinic", "pin", "636001", "_mode", "update")), false, admin);
		assertThat(items(clients.list("old clinic", null, null, null, null, 1)).getFirst()).containsEntry("city", "Kottayam")
			.containsEntry("state", "Kerala");
		assertThat(items(clients.list("set clinic", null, null, null, null, 1)).getFirst()).containsEntry("city", "Vaikom")
			.containsEntry("state", "Kerala");
	}

	/** A file's SRF No column gives each client its SRF in our format; one it has stays, and two clients never share one. */
	@Test
	@SuppressWarnings("unchecked")
	void importGivesTheFilesSrfNumber() {
		String year = String.format("%02d", LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).getYear() % 100);
		Map<String, String> one = Map.of("name", "One Clinic", "srf", "001");
		List<Map<String, String>> rows = List.of(one, Map.of("name", "Two Clinic", "srf", "SRF 002"), Map.of("name", "Same Clinic", "srf", "1"),
				Map.of("name", "None Clinic"));
		for (boolean dryRun : new boolean[] { true, false }) {
			List<Map<String, Object>> results = (List<Map<String, Object>>) imports.importRows(rows, dryRun, admin).get("rows");
			assertThat(results).extracting(r -> r.get("ok")).containsExactly(true, true, false, true);
			assertThat(results.getFirst()).containsEntry("srf", "BRS/" + year + "/RN/0001");
			assertThat((String) results.get(2).get("error")).contains("SRF BRS/" + year + "/RN/0001");
		}
		assertThat(items(clients.list(null, null, null, null, null, 1))).extracting(c -> c.get("name") + " " + c.get("srfNo"))
			.containsExactly("One Clinic BRS/" + year + "/RN/0001", "Two Clinic BRS/" + year + "/RN/0002", "None Clinic null");

		// Added again on purpose: the second entry has no SRF until its first request.
		Map<String, String> again = new java.util.HashMap<>(one);
		again.put("_mode", "again");
		assertThat(imports.importRows(List.of(again), false, admin)).containsEntry("imported", 1);

		// A client registered without one takes it from the file, also where an earlier import kept it as an own column.
		imports.importRows(List.of(Map.of("name", "None Clinic", "x:SRF No", "009", "_mode", "update")), false, admin);
		imports.importRows(List.of(Map.of("name", "None Clinic", "srf", "009", "_mode", "update")), false, admin);
		imports.importRows(List.of(Map.of("name", "None Clinic", "srf", "010", "_mode", "update")), false, admin);
		assertThat(items(clients.list("none clinic", null, null, null, null, 1)).getFirst()).containsEntry("srfNo", "BRS/" + year + "/RN/0009")
			.containsEntry("extra", Map.of());
	}

	/** The same client twice in a file: left out, or added as well when the user says so; both can then be edited. */
	@Test
	@SuppressWarnings("unchecked")
	void importAddsADoubleEntryWhenAsked() {
		Map<String, String> row = Map.of("name", "Twin Dental", "city", "Salem", "state", "Tamil Nadu", "elora", "TN-77");
		List<Map<String, Object>> dry = (List<Map<String, Object>>) imports.importRows(List.of(Map.of("name", "First Clinic"), row, row), true, admin)
			.get("rows");
		assertThat(dry).extracting(r -> r.get("ok")).containsExactly(true, true, false);
		assertThat(dry.get(2)).containsEntry("repeatOf", 2);
		assertThat(count("client")).isZero();

		Map<String, String> again = new java.util.HashMap<>(row);
		again.put("_mode", "again");
		Map<String, Object> saved = imports.importRows(List.of(row, again), false, admin);
		assertThat(saved).containsEntry("imported", 2).containsEntry("invalid", 0);
		List<Map<String, Object>> twins = items(clients.list("twin dental", null, null, null, null, 1));
		assertThat(twins).hasSize(2);
		ClientForm edited = new ClientForm("Twin Dental", "HOSPITAL", "9000000003", null, null, "Salem", null, "Tamil Nadu", null, null, "TN-77",
				null, null, null, null, null, null, List.of());
		twins.forEach(t -> clients.update(((Number) t.get("id")).longValue(), edited, admin));

		// Nobody asked: the form and a later file still refuse it.
		assertThat(refused(() -> clients.create(clientForm("Twin Dental", "Salem", "Tamil Nadu", null), admin)).field()).isEqualTo("name");
		assertThat(imports.importRows(List.of(row), false, admin)).containsEntry("imported", 0).containsEntry("duplicates", 1);
	}

	/** One name in two states, or two cities, is two clients: in a file, on the form, and when the file comes again. */
	@Test
	@SuppressWarnings("unchecked")
	void importKeepsOneNameInTwoStatesAsTwoClients() {
		List<Map<String, String>> rows = List.of(Map.of("name", "City Scans", "state", "Kerala", "phone", "9000000011"),
				Map.of("name", "City Scans", "state", "Tamil Nadu", "phone", "9000000012"),
				Map.of("name", "Metro Lab", "city", "Salem", "state", "Tamil Nadu"),
				Map.of("name", "Metro Lab", "city", "Erode", "state", "Tamil Nadu"));
		assertThat((List<Map<String, Object>>) imports.importRows(rows, true, admin).get("rows")).extracting(r -> r.get("ok"))
			.containsOnly(true);
		assertThat(imports.importRows(rows, false, admin)).containsEntry("imported", 4).containsEntry("invalid", 0);
		assertThat(items(clients.list("city scans", null, null, null, null, 1))).extracting(c -> c.get("state") + " " + c.get("phone"))
			.containsExactlyInAnyOrder("Kerala 9000000011", "Tamil Nadu 9000000012");

		clients.create(clientForm("City Scans", null, "Karnataka", null), admin);
		assertThat(refused(() -> clients.create(clientForm("City Scans", null, "Kerala", null), admin)).field()).isEqualTo("name");

		Map<String, Object> second = imports.importRows(rows.subList(0, 2), true, admin);
		assertThat(second).containsEntry("duplicates", 2);
		assertThat((List<Map<String, Object>>) second.get("rows")).extracting(r -> r.get("clientCode")).doesNotContainNull()
			.doesNotHaveDuplicates();
	}

	/** "_mode" fill puts the file's details only where the client has none; a value that can't be saved is left out with a note. */
	@Test
	@SuppressWarnings("unchecked")
	void importFillsOnlyTheEmptyDetailsOfARegisteredClient() {
		long id = (long) clients.create(new ClientForm("Gap Hospital", "HOSPITAL", "9000000021", null, null, "Salem", null, "Tamil Nadu",
				null, null, null, null, null, null, null, null, null, List.of()), admin).get("id");
		Map<String, String> row = new java.util.HashMap<>(Map.of("name", "Gap Hospital", "phone", "9999999999", "email", "gap@example.com",
				"address", "5 Main Road", "pin", "636001", "rso", "Dr Mani", "x:Beds", "30"));
		Map<String, Object> dry = ((List<Map<String, Object>>) imports.importRows(List.of(row), true, admin).get("rows")).getFirst();
		assertThat(dry).containsEntry("duplicate", true).containsEntry("fills", List.of("Email", "Address", "PIN", "RSO name", "Beds"))
			.doesNotContainKey("notes");
		assertThat(clients.get(id, admin).get("email")).isNull();

		row.put("_mode", "fill");
		assertThat(imports.importRows(List.of(row), false, admin)).containsEntry("filled", 1).containsEntry("updated", 0)
			.containsEntry("imported", 0);
		assertThat(clients.get(id, admin)).containsEntry("phone", "9000000021").containsEntry("email", "gap@example.com")
			.containsEntry("address", "5 Main Road").containsEntry("pin", "636001").containsEntry("rsoName", "Dr Mani")
			.containsEntry("extra", Map.of("Beds", "30"));

		row.remove("_mode");
		dry = ((List<Map<String, Object>>) imports.importRows(List.of(row), true, admin).get("rows")).getFirst();
		assertThat(dry).containsEntry("fills", List.of());

		Map<String, Object> result = ((List<Map<String, Object>>) imports.importRows(List.of(Map.of("name", "Gap Hospital",
				"gstin", GSTIN.replace('6', '7'), "district", "Salem", "_mode", "fill")), false, admin).get("rows")).getFirst();
		assertThat(result).containsEntry("ok", true).containsEntry("fills", List.of("District"));
		assertThat((List<String>) result.get("notes")).singleElement().asString().startsWith("GSTIN");
		assertThat(clients.get(id, admin)).containsEntry("gstin", null).containsEntry("district", "Salem");
	}

	/** A row with a wrong value is left out, or added without the value when the user says so. */
	@Test
	@SuppressWarnings("unchecked")
	void importAddsARowWithoutItsWrongValueWhenAsked() {
		clients.create(clientForm("Same Clinic", "Salem", "Tamil Nadu", null), admin);
		clients.create(clientForm("Same Clinic", "Erode", "Tamil Nadu", null), admin);
		List<Map<String, String>> rows = List.of(
				Map.of("name", "Identity Dental", "city", "Kadappa", "email", "a@b", "phone", "9000000031", "contact", "Ravi",
						"contactPhone", "9000000032", "contactEmail", "ravi@x", "gstin", GSTIN.replace('6', '7')),
				Map.of("name", "Same Clinic", "phone", "9000000033"), Map.of("name", "ab"), Map.of("city", "Salem"));
		List<Map<String, Object>> dry = (List<Map<String, Object>>) imports.importRows(rows, true, admin).get("rows");
		assertThat(dry).extracting(r -> r.get("ok")).containsOnly(false);
		assertThat(dry).extracting(r -> r.get("canAdd")).containsExactly(true, true, null, null);
		assertThat((List<String>) dry.getFirst().get("notes")).hasSize(3).anyMatch(n -> n.startsWith("Email \"a@b\""))
			.anyMatch(n -> n.startsWith("Contact email \"ravi@x\""));
		assertThat(count("client")).isEqualTo(2);

		List<Map<String, String>> loose = rows.stream().map(r -> {
			Map<String, String> row = new java.util.HashMap<>(r);
			row.put("_mode", "loose");
			return (Map<String, String>) row;
		}).toList();
		assertThat(imports.importRows(loose, false, admin)).containsEntry("imported", 2).containsEntry("invalid", 2);
		long id = ((Number) items(clients.list("identity", null, null, null, null, 1)).getFirst().get("id")).longValue();
		Map<String, Object> now = clients.get(id, admin);
		assertThat(now).containsEntry("phone", "9000000031").containsEntry("email", null).containsEntry("gstin", null);
		assertThat((List<Map<String, Object>>) now.get("contacts")).singleElement()
			.satisfies(c -> assertThat(c).containsEntry("name", "Ravi").containsEntry("phone", "9000000032").containsEntry("email", null));
	}

	/** The list has the address and the registered mobile and email too, for a client without a contact person. */
	@Test
	void listShowsWhatTheFileHad() {
		imports.importRows(List.of(Map.of("name", "Pearl Dental", "address", "Near the bank, Kallara", "phone", "9000000002",
				"email", "pearl@example.com", "pin", "686611")), false, admin);
		assertThat(items(clients.list("pearl", null, null, null, null, 1)).getFirst()).containsEntry("address", "Near the bank, Kallara")
			.containsEntry("phone", "9000000002").containsEntry("email", "pearl@example.com").containsEntry("contactName", null);
	}

	/** A column of the sheet we have no field for can be added as a new one: "x:" and its heading. */
	@Test
	@SuppressWarnings("unchecked")
	void importAddsTheOfficesOwnColumns() {
		Map<String, Object> first = imports.importRows(List.of(Map.of("name", "Bed Hospital", "x:Beds", "40", "x:Zone", "South"),
				Map.of("name", "Login Hospital", "x:Portal password", "abc")), false, admin);
		assertThat(first).containsEntry("imported", 1);
		assertThat((String) ((List<Map<String, Object>>) first.get("rows")).get(1).get("error")).contains("Credential Manager");
		assertThat(clients.columns()).containsExactlyInAnyOrder("Beds", "Zone");
		Map<String, Object> listed = items(clients.list("bed", null, null, null, null, 1)).getFirst();
		assertThat(listed).containsEntry("extra", Map.of("Beds", "40", "Zone", "South"));
		long id = ((Number) listed.get("id")).longValue();

		// Another file writes the heading its own way and leaves Zone out: one column, and Zone stays.
		imports.importRows(List.of(Map.of("name", "Bed Hospital", "x:BEDS", "55", "_mode", "update")), false, admin);
		assertThat(clients.columns()).containsExactlyInAnyOrder("Beds", "Zone");
		assertThat(clients.get(id, admin)).containsEntry("extra", Map.of("Beds", "55", "Zone", "South"));
		assertThat(clients.exportCsv("bed", null, null, null, null, admin)).contains("\"Beds\"", "\"Zone\"", "\"55\"", "\"South\"");

		// The form clears a column with a blank value; a check alone saves nothing.
		clients.update(id, new ClientForm("Bed Hospital", "HOSPITAL", null, null, null, "Salem", null, "Tamil Nadu", null, null, null, null,
				null, null, null, null, null, List.of(), Map.of("Beds", "60", "Zone", "")), admin);
		assertThat(clients.get(id, admin)).containsEntry("extra", Map.of("Beds", "60"));
		imports.importRows(List.of(Map.of("name", "Dry Hospital", "x:Floors", "3")), true, admin);
		assertThat(clients.columns()).containsExactly("Beds");
		clients.delete(id, "Bed Hospital", admin);
		assertThat(clients.columns()).isEmpty();
	}

	/** A registered client in the file is a duplicate; with "_mode" update it fills in the file's details and keeps the rest. */
	@Test
	@SuppressWarnings("unchecked")
	void importOffersToUpdateARegisteredClient() {
		long kg = (long) clients.create(new ClientForm("KG Hospital", "HOSPITAL", "0422 2200001", null, "Arts College Road", "Coimbatore",
				null, "Tamil Nadu", null, null, "TN-10231", null, null, null, null, null, null,
				List.of(new ClientForm.Contact("Anitha", "Manager", "9843000001", null, true, null))), admin).get("id");
		Map<String, String> row = Map.of("name", "kg  hospital", "city", "Coimbatore", "email", "front@kg.example",
				"contact", "Ravi", "contactPhone", "9843000002");

		Map<String, Object> dry = imports.importRows(List.of(row), true, accounts);
		Map<String, Object> result = ((List<Map<String, Object>>) dry.get("rows")).getFirst();
		assertThat(result).containsEntry("ok", false).containsEntry("duplicate", true).containsEntry("existing", "CL-0001 · KG Hospital")
			.doesNotContainKey("updateError");
		assertThat(dry).containsEntry("duplicates", 1);
		assertThat(clients.get(kg, admin).get("email")).isNull();

		Map<String, String> update = new java.util.HashMap<>(row);
		update.put("_mode", "update");
		Map<String, Object> saved = imports.importRows(List.of(update), false, accounts);
		assertThat(saved).containsEntry("imported", 0).containsEntry("updated", 1).containsEntry("valid", 1);
		Map<String, Object> now = clients.get(kg, admin);
		assertThat(now).containsEntry("email", "front@kg.example").containsEntry("phone", "0422 2200001")
			.containsEntry("eloraInstituteId", "TN-10231").containsEntry("address", "Arts College Road");
		assertThat((List<Map<String, Object>>) now.get("contacts")).extracting(c -> c.get("name"), c -> c.get("isPrimary"))
			.containsExactly(org.assertj.core.groups.Tuple.tuple("Anitha", true), org.assertj.core.groups.Tuple.tuple("Ravi", false));
		assertThat(count("client")).isEqualTo(1);
	}

	/**
	 * Folder-wise import: inside a folder new clients go there (blank Type included); the Type column decides only when
	 * asked, matching the office's own folders by name; an unknown Type is refused, not put in Hospital; and a registered
	 * client keeps its folder unless the row asks to move it.
	 */
	@Test
	@SuppressWarnings("unchecked")
	void importPutsClientsInTheChosenFolder() {
		String college = (String) clients.addFolder("Medical college", admin).get("code");
		long kg = (long) clients.create(new ClientForm("KG Hospital", "LAB", null, null, null, "Coimbatore",
				null, "Tamil Nadu", null, null, null, null, null, null, null, null, null, List.of()), admin).get("id");
		List<Map<String, String>> rows = List.of(
				Map.of("name", "Smile Dental", "city", "Salem", "state", "Tamil Nadu"),
				Map.of("name", "Kovai Scans", "type", "Scan centre", "city", "Erode", "state", "Tamil Nadu"),
				Map.of("name", "PSG Medical College", "type", "medical  COLLEGE", "city", "Coimbatore", "state", "Tamil Nadu"),
				Map.of("name", "Odd Place", "type", "Casino", "city", "Erode", "state", "Tamil Nadu"),
				Map.of("name", "KG Hospital", "type", "Hospital", "city", "Coimbatore", "state", "Tamil Nadu"));

		// Inside Dental clinic, Type column ignored: every new row goes to Dental clinic.
		List<Map<String, Object>> inside = (List<Map<String, Object>>) imports.importRows(rows, true, "DENTAL_CLINIC", false, accounts).get("rows");
		assertThat(inside).extracting(r -> r.get("ok")).containsExactly(true, true, true, true, false);
		assertThat(inside.subList(0, 4)).allSatisfy(r -> assertThat(r).containsEntry("folder", "Dental clinic"));
		assertThat(inside.get(4)).containsEntry("currentFolder", "Lab").containsEntry("folder", "Dental clinic");

		// Inside Dental clinic, Type column used: blank Type stays in Dental, the office's folder is found by name.
		List<Map<String, Object>> byType = (List<Map<String, Object>>) imports.importRows(rows, true, "DENTAL_CLINIC", true, accounts).get("rows");
		assertThat(byType).extracting(r -> r.get("folder"))
			.containsExactly("Dental clinic", "Diagnostic centre", "Medical college", null, "Hospital");
		assertThat(byType.get(3)).containsEntry("ok", false).containsEntry("unknownType", "Casino");
		assertThat((String) byType.get(3).get("error")).contains("not a client type");
		assertThat(count("client")).isEqualTo(1);

		// Saved: the registered client is updated but stays in Lab; with _move it goes to the row's folder.
		Map<String, String> update = new java.util.HashMap<>(rows.get(4));
		update.put("_mode", "update");
		assertThat(imports.importRows(List.of(rows.get(2), update), false, null, true, accounts))
			.containsEntry("imported", 1).containsEntry("updated", 1);
		assertThat(clients.get(kg, admin)).containsEntry("type", "LAB");
		assertThat(items(clients.list("psg", null, null, null, null, 1)).getFirst()).containsEntry("type", college);
		update.put("_move", "1");
		Map<String, Object> moved = ((List<Map<String, Object>>) imports.importRows(List.of(update), false, null, true, accounts).get("rows")).getFirst();
		assertThat(moved).containsEntry("moved", true);
		assertThat(clients.get(kg, admin)).containsEntry("type", "HOSPITAL");
		assertThat(refused(() -> imports.importRows(rows, true, "NO_SUCH", false, accounts)).status()).isEqualTo(HttpStatus.BAD_REQUEST);
	}

	/**
	 * A visit the Scheduler booked shows on the timeline at once, "engineer to be assigned"; once an engineer is
	 * assigned it is the request's visit, shown once with the engineer.
	 */
	@Test
	void visitBookedInTheSchedulerIsOnTheTimelineOnce() {
		long id = client("KG Hospital");
		long machine = machine(id, "A1", null);
		LocalDate day = TODAY.plusDays(3);
		long visit = ((Number) scheduler.book(new BookingForm(request(id, machine), null, null, null, null, null, day), admin).get("id")).longValue();
		assertThat(events(id)).filteredOn(e -> "VISIT".equals(e.get("type")))
			.extracting(e -> e.get("day"), e -> e.get("detail"), e -> e.get("planned"))
			.containsExactly(org.assertj.core.groups.Tuple.tuple(day.toString(), "engineer to be assigned", true));
		int version = ((Number) scheduler.get(visit, admin).get("version")).intValue();
		scheduler.assignEngineer(visit, new EngineerForm(engineer.id(), version, "Coimbatore route", true), admin);
		assertThat(events(id)).filteredOn(e -> "VISIT".equals(e.get("type")))
			.extracting(e -> e.get("day"), e -> e.get("detail"))
			.containsExactly(org.assertj.core.groups.Tuple.tuple(day.toString(), "engineer"));
	}

	/** The day a client was added is not an event; a new client has an empty timeline, not a 404. */
	@Test
	void timelineIsNewestFirst() {
		long id = client("KG Hospital");
		assertThat(events(id)).isEmpty();
		request(id, machine(id, "A1", null));
		List<Map<String, Object>> events = events(id);
		assertThat(events).extracting(row -> row.get("type"))
			.containsExactlyInAnyOrder("REQUEST_RAISED", "MACHINE_ADDED");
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
		// Logging on the timeline is not editing the client: "last edited" still names who saved its details.
		@SuppressWarnings("unchecked")
		Map<String, Object> edited = (Map<String, Object>) clients.get(id, admin).get("lastEdited");
		assertThat(edited).containsEntry("by", "admin").containsEntry("action", "CREATE");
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
	void onlyAdminAndAccountsMayEditAndOnlyAdminSeesMoney() {
		long id = client("KG Hospital");
		for (var user : List.of(engineer, viewer)) {
			assertThat(refused(() -> clients.create(clientForm("New One", "Salem", "Tamil Nadu", null), user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
			assertThat(refused(() -> clients.deactivate(id, "Hospital closed", user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
			assertThat(clients.get(id, user)).doesNotContainKey("outstanding");
		}
		assertThat(clients.get(id, accounts)).doesNotContainKey("outstanding");
		assertThat(clients.get(id, admin)).containsKey("outstanding");
	}
}
