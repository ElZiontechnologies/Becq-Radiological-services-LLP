package com.becq.qamanager.compliance.files;

/** What the app needs to know about a saved file, without its bytes. */
public record StoredFile(long id, String originalName, String contentType) {
}
