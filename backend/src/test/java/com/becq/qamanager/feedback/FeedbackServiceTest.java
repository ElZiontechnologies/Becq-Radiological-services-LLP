package com.becq.qamanager.feedback;

import java.util.List;

import com.becq.qamanager.crm.common.ApiException;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FeedbackServiceTest {

	private static final String ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";

	@Test
	void sharedSheetLinksBecomeCsvExports() {
		assertThat(FeedbackService.csvUrl("https://docs.google.com/spreadsheets/d/" + ID + "/edit#gid=1234"))
			.isEqualTo("https://docs.google.com/spreadsheets/d/" + ID + "/export?format=csv&gid=1234");
		assertThat(FeedbackService.csvUrl("https://docs.google.com/spreadsheets/d/" + ID + "/edit?usp=sharing"))
			.isEqualTo("https://docs.google.com/spreadsheets/d/" + ID + "/export?format=csv");
		assertThat(FeedbackService.csvUrl("https://docs.google.com/spreadsheets/u/1/d/" + ID + "/edit?gid=987#gid=987"))
			.isEqualTo("https://docs.google.com/spreadsheets/d/" + ID + "/export?format=csv&gid=987");
	}

	@Test
	void publishedLinksAreReadAsCsv() {
		assertThat(FeedbackService.csvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-" + ID + "/pubhtml"))
			.isEqualTo("https://docs.google.com/spreadsheets/d/e/2PACX-" + ID + "/pub?output=csv");
		assertThat(FeedbackService.csvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-" + ID + "/pub?gid=55&single=true&output=csv"))
			.isEqualTo("https://docs.google.com/spreadsheets/d/e/2PACX-" + ID + "/pub?output=csv&single=true&gid=55");
	}

	@Test
	void otherLinksAreRefused() {
		assertThatThrownBy(() -> FeedbackService.csvUrl("https://forms.gle/5rpFBbRDwyx1Tmk17"))
			.isInstanceOf(ApiException.class).hasMessageContaining("form link");
		assertThatThrownBy(() -> FeedbackService.csvUrl("http://169.254.169.254/latest"))
			.isInstanceOf(ApiException.class).hasMessageContaining("Not a Google Sheets link");
		assertThatThrownBy(() -> FeedbackService.csvUrl("https://docs.google.com.evil.example/spreadsheets/d/" + ID))
			.isInstanceOf(ApiException.class);
	}

	@Test
	void csvKeepsQuotedCommasQuotesAndLineBreaks() {
		String csv = "﻿Timestamp,Name,Comments\r\n10/12/2026 9:00:00,\"Ravi, KG\",\"Good \"\"fast\"\" work\nThanks\"\r\n,,\r\n";
		assertThat(FeedbackService.parse(csv)).containsExactly(
				List.of("Timestamp", "Name", "Comments"),
				List.of("10/12/2026 9:00:00", "Ravi, KG", "Good \"fast\" work\nThanks"),
				List.of("", "", ""));
	}
}
