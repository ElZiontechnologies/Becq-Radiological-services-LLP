package com.becq.qamanager.compliance.files;

/** The upload breaks a rule (type, size, empty). The message is safe to show to the user. */
public class FileRejectedException extends RuntimeException {

	public FileRejectedException(String message) {
		super(message);
	}
}
