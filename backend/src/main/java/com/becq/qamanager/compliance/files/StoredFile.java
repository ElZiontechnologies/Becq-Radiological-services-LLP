package com.becq.qamanager.compliance.files;

import java.time.OffsetDateTime;

/** One row of stored_file, without its bytes. */
public record StoredFile(long id, String originalName, String contentType, long sizeBytes, String sha256,
		String ownerEntity, Long uploadedBy, OffsetDateTime uploadedAt) {
}
