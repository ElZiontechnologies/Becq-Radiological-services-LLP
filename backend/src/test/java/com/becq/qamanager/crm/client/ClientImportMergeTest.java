package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** "Update it" on an already registered client: the file's details win, blanks keep what is stored. */
class ClientImportMergeTest {

	private static Map<String, Object> stored() {
		Map<String, Object> contact = new HashMap<>();
		contact.put("id", 5L);
		contact.put("name", "Sample Contact A");
		contact.put("designation", "Biomedical engineer");
		contact.put("phone", "9000000001");
		contact.put("email", "bme@kg.example");
		contact.put("isPrimary", true);
		Map<String, Object> now = new HashMap<>();
		now.put("name", "KG Hospital");
		now.put("type", "HOSPITAL");
		now.put("phone", "0422 2200001");
		now.put("email", "office@kg.example");
		now.put("address", "Arts College Road");
		now.put("city", "Coimbatore");
		now.put("district", "Coimbatore");
		now.put("state", "Tamil Nadu");
		now.put("pin", "641018");
		now.put("eloraInstituteId", "TN-10231");
		now.put("nabhStatus", "ACCREDITED");
		now.put("nabhValidUntil", "2027-01-31");
		now.put("contacts", List.of(contact));
		return now;
	}

	@Test
	void fileValuesWinAndBlanksKeepWhatIsStored() {
		ClientForm form = ClientImportService.merged(stored(),
				Map.of("name", "KG Hospital", "city", "Coimbatore", "phone", "0422 2200099"), null);
		assertThat(form.phone()).isEqualTo("0422 2200099");
		assertThat(form.email()).isEqualTo("office@kg.example");
		assertThat(form.eloraInstituteId()).isEqualTo("TN-10231");
		assertThat(form.type()).isEqualTo("HOSPITAL");
		assertThat(form.nabhStatus()).isEqualTo("ACCREDITED");
		assertThat(form.nabhValidUntil()).hasToString("2027-01-31");
		assertThat(form.contacts()).singleElement().satisfies(c -> {
			assertThat(c.id()).isEqualTo(5L);
			assertThat(c.primary()).isTrue();
		});
	}

	@Test
	void aKnownContactIsUpdatedInPlace() {
		ClientForm form = ClientImportService.merged(stored(),
				Map.of("name", "KG Hospital", "contact", "sample  contact a", "contactPhone", "9000010006"), null);
		assertThat(form.contacts()).singleElement().satisfies(c -> {
			assertThat(c.id()).isEqualTo(5L);
			assertThat(c.phone()).isEqualTo("9000010006");
			assertThat(c.email()).isEqualTo("bme@kg.example");
		});
	}

	@Test
	void aNewContactIsAddedWithoutTakingPrimary() {
		ClientForm form = ClientImportService.merged(stored(),
				Map.of("name", "KG Hospital", "contact", "Demo Contact Six", "contactPhone", "9000010006"), null);
		assertThat(form.contacts()).hasSize(2);
		assertThat(form.contacts().get(1)).satisfies(c -> {
			assertThat(c.id()).isNull();
			assertThat(c.primary()).isFalse();
			assertThat(c.name()).isEqualTo("Demo Contact Six");
		});
	}

	@Test
	void typesFindTheFoldersByName() {
		// The office deleted Hospital and made it again (a new code), and has a folder of its own.
		ClientImportService.Folders folders = new ClientImportService.Folders(
				Map.of("hospital", "F1", "lab", "LAB", "medicalcollege", "F2"), Map.of("F1", "Hospital", "LAB", "Lab", "F2", "Medical college"));
		assertThat(folders.resolve("Multi speciality hospital")).isEqualTo("F1");
		assertThat(folders.resolve("Medical  College")).isEqualTo("F2");
		assertThat(folders.resolve("Laboratory")).isEqualTo("LAB");
		assertThat(folders.resolve("Dental clinic")).isNull();
		assertThat(folders.resolve("Casino")).isNull();
		ClientImportService.Target fromAll = new ClientImportService.Target(folders, null, true, null);
		assertThat(fromAll.code(Map.of("name", "A"))).isEqualTo("F1");
		ClientImportService.Target inside = new ClientImportService.Target(folders, "LAB", false, null);
		assertThat(inside.code(Map.of("name", "A", "type", "Casino"))).isEqualTo("LAB");
	}

	@Test
	void aTypeInTheFileNeverMovesTheClientByItself() {
		assertThat(ClientImportService.merged(stored(), Map.of("name", "KG Hospital", "type", "Scan centre"), null).type())
			.isEqualTo("HOSPITAL");
		assertThat(ClientImportService.merged(stored(), Map.of("name", "KG Hospital"), "DIAGNOSTIC_CENTRE").type())
			.isEqualTo("DIAGNOSTIC_CENTRE");
	}
}
