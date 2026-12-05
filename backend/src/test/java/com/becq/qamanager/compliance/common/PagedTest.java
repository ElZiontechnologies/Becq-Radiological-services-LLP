package com.becq.qamanager.compliance.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PagedTest {

	@Test
	void keepsThePageInRange() {
		assertThat(Paged.clamp(0, 0)).isEqualTo(1);
		assertThat(Paged.clamp(5, 21)).isEqualTo(3);
		assertThat(Paged.clamp(2, 20)).isEqualTo(2);
		assertThat(Paged.clamp(3, 20)).isEqualTo(2);
		assertThat(Paged.clamp(-4, 100)).isEqualTo(1);
	}
}
