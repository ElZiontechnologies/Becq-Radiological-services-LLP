package com.becq.qamanager.compliance.nabl;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UlrFormatTest {

	private static final String P = "NABLT0926TN19488";

	@Test
	void matchesBecqReport() {
		// BMD.xlsx: NABLT0926TN194882600000002
		assertThat(UlrFormat.format(P, 2026, '0', 2)).isEqualTo("NABLT0926TN194882600000002").hasSize(26);
		// C-ARM.xlsx: ...42
		assertThat(UlrFormat.format(P, 2026, '0', 42)).isEqualTo("NABLT0926TN194882600000042");
	}

	@Test
	void siteLocationIsCharacter19() {
		String ulr = UlrFormat.format(P, 2027, '1', 1);
		assertThat(ulr).isEqualTo("NABLT0926TN194882710000001");
		assertThat(ulr.charAt(18)).isEqualTo('1');
	}

	@Test
	void validation() {
		assertThat(UlrFormat.isValid(P, "NABLT0926TN194882600000002")).isTrue();
		assertThat(UlrFormat.isValid(P, "NABLT0926TN194882620000002")).isFalse();
		assertThat(UlrFormat.isValid(P, "ABC123")).isFalse();
		assertThat(UlrFormat.isValid(P, "NABLT0926TN194882600000000")).isFalse();
	}

	@Test
	void rejectsBadInput() {
		assertThatThrownBy(() -> UlrFormat.format("SHORT", 2026, '0', 1)).isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> UlrFormat.format(P, 2026, '2', 1)).isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> UlrFormat.format(P, 2026, '0', 0)).isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> UlrFormat.format(P, 2026, '0', 10_000_000)).isInstanceOf(IllegalArgumentException.class);
	}
}
