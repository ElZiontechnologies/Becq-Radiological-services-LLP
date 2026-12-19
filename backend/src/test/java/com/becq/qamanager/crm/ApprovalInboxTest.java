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
