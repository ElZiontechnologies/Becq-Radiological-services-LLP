package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class ClientCategoriesTest {

	/** In priority order, as rules() reads them. */
	private static final List<ClientCategories.Rule> RULES = List.of(
			rule(1, "Veterinary", "vet"), rule(2, "Dental", "pal maruthuvamanai"), rule(2, "Dental", "dental"),
			rule(3, "Medical college", "medical college"), rule(4, "Government", "gh"),
			rule(5, "Diagnostic / Scan", "x ray"), rule(5, "Diagnostic / Scan", "scans"),
			rule(6, "Hospital", "maruthuvamanai"), rule(6, "Hospital", "hospital"), rule(7, "Clinic", "clinic"));

	private static ClientCategories.Rule rule(long id, String category, String word) {
		return new ClientCategories.Rule(id, category, null, null, word);
	}

	private static String category(String name) {
		ClientCategories.Suggestion s = ClientCategories.suggest(name, RULES);
		return s == null ? null : s.category();
	}

	@Test
	void theMoreTellingWordWins() {
		assertThat(category("Smile Dental Clinic")).isEqualTo("Dental");
		assertThat(category("Sri Ram X-Ray Clinic")).isEqualTo("Diagnostic / Scan");
		assertThat(category("PSG Medical College Hospital")).isEqualTo("Medical college");
		assertThat(category("KG Hospital")).isEqualTo("Hospital");
		assertThat(category("Arun Clinic")).isEqualTo("Clinic");
		assertThat(category("Aarthi Scans & Labs")).isEqualTo("Diagnostic / Scan");
	}

	@Test
	void wholeWordsOnly() {
		assertThat(category("Hospitality Suites")).isNull();
		assertThat(category("Vettri Care")).isNull();
		assertThat(category("Ghandhi Care")).isNull();
		assertThat(category("Erode GH")).isEqualTo("Government");
	}

	@Test
	void tamilWords() {
		assertThat(category("Murugan Pal Maruthuvamanai")).isEqualTo("Dental");
		assertThat(category("Murugan Maruthuvamanai")).isEqualTo("Hospital");
	}

	@Test
	void noWordMeansAsk() {
		assertThat(category("Sri Murugan Care")).isNull();
		assertThat(category("")).isNull();
		assertThat(category(null)).isNull();
	}
}
