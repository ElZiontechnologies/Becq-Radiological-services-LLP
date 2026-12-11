package com.becq.qamanager.srf;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;

class WordPdfTest {

	@Test
	void aWordFileBecomesAPdf() throws Exception {
		assumeTrue(Files.exists(Path.of("C:/Program Files/LibreOffice/program/soffice.exe"))
				|| Files.exists(Path.of("/usr/bin/soffice")), "LibreOffice is not installed here");
		try (var form = getClass().getResourceAsStream("/srf/form.docx")) {
			assertThat(new String(new WordPdf("").convert(form.readAllBytes()), 0, 5)).isEqualTo("%PDF-");
		}
	}
}
