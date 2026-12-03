package com.becq.qamanager.compliance.files;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FileStorageRulesTest {

	private static final long MAX = 10L * 1024 * 1024;

	@Test
	void acceptsPdfJpgPng() {
		assertThat(FileStorageService.validate("%PDF-1.7 ...".getBytes(StandardCharsets.US_ASCII), MAX)).isEqualTo(FileType.PDF);
		assertThat(FileStorageService.validate(new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0 }, MAX)).isEqualTo(FileType.JPEG);
		assertThat(FileStorageService.validate(new byte[] { (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A }, MAX)).isEqualTo(FileType.PNG);
	}

	@Test
	void rejectsExeEvenWithPdfName() {
		byte[] exe = { 'M', 'Z', (byte) 0x90, 0 };
		assertThatThrownBy(() -> FileStorageService.validate(exe, MAX))
			.isInstanceOf(FileRejectedException.class).hasMessageContaining("PDF, JPG and PNG");
	}

	@Test
	void rejectsEmptyAndTooLarge() {
		assertThatThrownBy(() -> FileStorageService.validate(new byte[0], MAX)).isInstanceOf(FileRejectedException.class);
		byte[] big = new byte[(int) MAX + 1];
		big[0] = '%'; big[1] = 'P'; big[2] = 'D'; big[3] = 'F'; big[4] = '-';
		assertThatThrownBy(() -> FileStorageService.validate(big, MAX)).hasMessageContaining("10 MB");
	}

	@Test
	void cleansNames() {
		assertThat(FileStorageService.cleanName("C:\\Users\\x\\AERB licence.pdf", FileType.PDF)).isEqualTo("AERB licence.pdf");
		assertThat(FileStorageService.cleanName("../../etc/passwd", FileType.PDF)).isEqualTo("passwd");
		assertThat(FileStorageService.cleanName("a\"b<c>.pdf", FileType.PDF)).isEqualTo("a_b_c_.pdf");
		assertThat(FileStorageService.cleanName(null, FileType.PNG)).isEqualTo("file.png");
		assertThat(FileStorageService.cleanName("..", FileType.PDF)).isEqualTo("file.pdf");
	}
}
