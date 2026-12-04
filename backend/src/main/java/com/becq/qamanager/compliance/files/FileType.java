package com.becq.qamanager.compliance.files;

import java.util.Optional;

/** The file types we accept, recognised from the first bytes of the file, never from its name. */
public enum FileType {

	PDF("application/pdf", ".pdf"),
	JPEG("image/jpeg", ".jpg"),
	PNG("image/png", ".png");

	private final String contentType;
	private final String extension;

	FileType(String contentType, String extension) {
		this.contentType = contentType;
		this.extension = extension;
	}

	public String contentType() {
		return contentType;
	}

	public String extension() {
		return extension;
	}

	public static Optional<FileType> detect(byte[] head) {
		if (startsWith(head, 0x25, 0x50, 0x44, 0x46, 0x2D)) { // %PDF-
			return Optional.of(PDF);
		}
		if (startsWith(head, 0xFF, 0xD8, 0xFF)) {
			return Optional.of(JPEG);
		}
		if (startsWith(head, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) {
			return Optional.of(PNG);
		}
		return Optional.empty();
	}

	private static boolean startsWith(byte[] data, int... signature) {
		if (data == null || data.length < signature.length) {
			return false;
		}
		for (int i = 0; i < signature.length; i++) {
			if ((data[i] & 0xFF) != signature[i]) {
				return false;
			}
		}
		return true;
	}
}
