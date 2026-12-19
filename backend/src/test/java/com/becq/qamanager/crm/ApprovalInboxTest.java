package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.crm.approval.ApprovalService;
import com.becq.qamanager.crm.client.ClientForm;
import com.becq.qamanager.crm.common.ApiException;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;

class ApprovalInboxTest extends CrmIntegrationTest {

	@Autowired
	ApprovalService approvals;

	private long client(String name, String type) {
		return (long) clients.create(new ClientForm(name, type, null, null, null, "Coimbatore", null, "Tamil Nadu", null, null,
				null, null, null, null, null, null, null, List.of()), admin).get("id");
	}

	private String typeOf(long id) {
		return jdbc.sql("SELECT type FROM client WHERE id = :id").param("id", id).query(String.class).single();
	}

	@SuppressWarnings("unchecked")
	private List<Map<String, Object>> open(String kind) {
		return (List<Map<String, Object>>) approvals.list(true, kind, admin).get("items");
	}

	private long only(String kind) {
		List<Map<String, Object>> cards = open(kind);
		assertThat(cards).hasSize(1);
		return (long) cards.getFirst().get("id");
	}

	@Autowired
	com.becq.qamanager.crm.client.ClientMatcher matcher;

	@Test
	void aLikelySameClientIsListedWithWhy() {
		long kg = client("K.G. Hospitals", "HOSPITAL");
		jdbc.sql("UPDATE client SET gstin = '33AABCK1234F1Z6', pin = '641018' WHERE id = :id").param("id", kg).update();
		client("PSG Hospital", "HOSPITAL");

		var byName = matcher.find(new com.becq.qamanager.crm.client.ClientMatcher.Entry("KG Hospital", "Coimbatore", null, null,
				null, null), 0);
		assertThat(byName).singleElement().satisfies(c -> assertThat(c).containsEntry("id", kg).containsEntry("sure", false)
			.extractingByKey("reasons").asInstanceOf(org.assertj.core.api.InstanceOfAssertFactories.LIST)
			.containsExactly("Same name", "Same city"));

		// Another name, another city, but the same GSTIN: still listed, as sure.
		var byGstin = matcher.find(new com.becq.qamanager.crm.client.ClientMatcher.Entry("Kovai Medical", "Salem", null, null,
				"33AABCK1234F1Z6", null), 0);
		assertThat(byGstin).singleElement().satisfies(c -> assertThat(c).containsEntry("sure", true));

		// The same name in another town is someone else.
		assertThat(matcher.find(new com.becq.qamanager.crm.client.ClientMatcher.Entry("KG Hospital", "Madurai", null, null, null,
				null), 0)).isEmpty();
		assertThat(matcher.find(new com.becq.qamanager.crm.client.ClientMatcher.Entry("KG Hospital", "Coimbatore", null, null,
				null, null), kg)).isEmpty();
	}

	@Autowired
	com.becq.qamanager.crm.approval.ImportApprovals importApprovals;

	private long clientCount() {
		return jdbc.sql("SELECT count(*) FROM client").query(Long.class).single();
	}

	@Test
	void importedRowsWaitForTheAdmin() {
		long kg = client("K.G. Hospitals", "HOSPITAL");
		List<Map<String, String>> rows = List.of(
				Map.of("name", "KG Hospital", "type", "Hospital", "city", "Coimbatore", "state", "Tamil Nadu"),
				Map.of("name", "Arun Scans", "type", "Lab", "city", "Erode", "state", "Tamil Nadu"),
				Map.of("name", "Bala Clinic", "type", "Hospital", "city", "Salem", "state", "Tamil Nadu"));
		Map<String, Object> summary = importApprovals.queue(rows, null, true, "clients.xlsx", accounts);
		assertThat(summary).containsEntry("queued", 3).containsEntry("imported", 0);
		assertThat(clientCount()).isEqualTo(1);

		List<Map<String, Object>> cards = open("NEW_CLIENT");
		assertThat(cards).hasSize(3);
		Map<String, Object> maybeKg = cards.getFirst();
		assertThat(maybeKg).containsEntry("groupKey", null).containsEntry("source", "Import clients.xlsx, row 1");
		assertThat((List<?>) ((Map<?, ?>) maybeKg.get("payload")).get("matches")).hasSize(1);

		// "It is K.G. Hospitals": nothing added, its empty details filled.
		approvals.decide((long) maybeKg.get("id"), "SAME", String.valueOf(kg), admin);
		assertThat(clientCount()).isEqualTo(1);

		// Added in another type than the sheet's, then taken back.
		long arun = (long) cards.get(1).get("id");
		approvals.decide(arun, "ADD", "DIAGNOSTIC_CENTRE", admin);
		assertThat(jdbc.sql("SELECT type FROM client WHERE name = 'Arun Scans'").query(String.class).single()).isEqualTo("DIAGNOSTIC_CENTRE");
		approvals.undo(arun, admin);
		assertThat(clientCount()).isEqualTo(1);

		approvals.decide((long) cards.get(2).get("id"), "REJECT", null, admin);
		assertThat(clientCount()).isEqualTo(1);
		assertThatThrownBy(() -> approvals.decide(arun, "ADD", null, accounts)).isInstanceOf(ApiException.class);
	}

	@Test
	void nothingChangesUntilTheAdminApprovesAndItCanBeUndone() {
		long kg = client("KG Hospital", "LAB");
		long lab = client("Aarthi Scans", "LAB");
		assertThatThrownBy(() -> approvals.checkCategories(accounts)).isInstanceOf(ApiException.class);

		approvals.checkCategories(admin);
		assertThat(typeOf(kg)).isEqualTo("LAB");
		long card = only("CATEGORY");
		assertThat(open("CATEGORY").getFirst()).extractingByKey("payload").asInstanceOf(
				org.assertj.core.api.InstanceOfAssertFactories.MAP).containsEntry("toCode", "HOSPITAL").containsEntry("fromCode", "LAB");
		assertThat(approvals.pendingCount(admin)).isGreaterThanOrEqualTo(1);
		assertThat(approvals.pendingCount(viewer)).isZero();

		// Running the check again asks nothing new.
		approvals.checkCategories(admin);
		assertThat(open("CATEGORY")).hasSize(1);

		approvals.decide(card, "APPROVE", null, admin);
		assertThat(typeOf(kg)).isEqualTo("HOSPITAL");
		assertThat(typeOf(lab)).isEqualTo("LAB");
		assertThatThrownBy(() -> approvals.decide(card, "APPROVE", null, admin)).hasMessageContaining("decided");

		approvals.undo(card, admin);
		assertThat(typeOf(kg)).isEqualTo("LAB");
		assertThat(open("CATEGORY")).hasSize(1);

		// Turned down: it is not asked again.
		approvals.decide(card, "REJECT", null, admin);
		assertThat(typeOf(kg)).isEqualTo("LAB");
		approvals.checkCategories(admin);
		assertThat(open("CATEGORY")).isEmpty();
	}

	@Test
	void aTypeThatDoesNotExistIsMadeOnlyWhenTheAdminSaysSo() {
		long smile = client("Smile Dental Clinic", "OTHER");
		long tooth = client("Tooth Care Dental", "OTHER");
		approvals.checkCategories(admin);
		assertThat(jdbc.sql("SELECT count(*) FROM client_folder WHERE lower(name) = 'dental'").query(Integer.class).single()).isZero();
		long ask = only("NEW_CATEGORY");

		approvals.decide(ask, "CREATE", null, admin);
		String dental = jdbc.sql("SELECT code FROM client_folder WHERE name = 'Dental'").query(String.class).single();
		// The clients are asked about one by one (or all together): still not moved.
		assertThat(typeOf(smile)).isEqualTo("OTHER");
		List<Map<String, Object>> moves = open("CATEGORY");
		assertThat(moves).hasSize(2).allSatisfy(m -> assertThat(m).containsEntry("groupKey", "CATEGORY:" + dental));

		approvals.decide((long) moves.getFirst().get("id"), "APPROVE", null, admin);
		assertThatThrownBy(() -> approvals.undo(ask, admin)).hasMessageContaining("undo those");
		approvals.undo((long) moves.getFirst().get("id"), admin);

		approvals.undo(ask, admin);
		assertThat(open("CATEGORY")).isEmpty();
		assertThat(jdbc.sql("SELECT count(*) FROM client_folder WHERE code = :code").param("code", dental).query(Integer.class)
			.single()).isZero();
		assertThat(typeOf(tooth)).isEqualTo("OTHER");

		// Sent to an existing type instead; put back as the other tests expect it.
		approvals.decide(ask, "USE", "DENTAL_CLINIC", admin);
		assertThat(open("CATEGORY")).hasSize(2);
		approvals.undo(ask, admin);
		approvals.decide(ask, "REJECT", null, admin);
	}
}
