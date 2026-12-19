package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ClientMatcherTest {

	@Test
	void commonWordsAndDotsDoNotCount() {
		assertThat(ClientMatcher.core("K.G. Hospitals Pvt Ltd")).isEqualTo("kg");
		assertThat(ClientMatcher.alike("K.G. Hospitals", "KG Hospital")).isEqualTo(100);
		assertThat(ClientMatcher.alike("Sri Ramakrishna Hospital", "Ramakrishna Hospitals")).isEqualTo(100);
	}

	@Test
	void shortFormsAreSeen() {
		assertThat(ClientMatcher.alike("KGH", "K G Hospital")).isGreaterThanOrEqualTo(ClientMatcher.ALIKE);
	}

	@Test
	void aSpellingSlipIsAlikeButAnotherNameIsNot() {
		assertThat(ClientMatcher.alike("Ramakrishna Hospital", "Ramakrisna Hospital")).isGreaterThanOrEqualTo(ClientMatcher.ALIKE);
		assertThat(ClientMatcher.alike("KG Hospital", "PSG Hospital")).isLessThan(ClientMatcher.ALIKE);
		assertThat(ClientMatcher.alike("Smile Dental", "Smile Scans")).isLessThan(ClientMatcher.ALIKE);
	}
}
