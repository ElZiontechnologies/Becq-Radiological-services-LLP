package com.becq.qamanager.compliance.files;

import java.time.OffsetDateTime;

/** One row of stored_file. The s3Key is internal and never sent to the browser. */
public record StoredFile(long id, String s3Key, String originalName, String contentType, long sizeBytes,
		String sha256, String ownerEntity, Long uploadedBy, OffsetDateTime uploadedAt) {
}
