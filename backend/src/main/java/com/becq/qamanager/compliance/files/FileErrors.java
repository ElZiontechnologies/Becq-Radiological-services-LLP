package com.becq.qamanager.compliance.files;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

/** Turns upload problems from any controller into {"error", "field": "file"}. */
@RestControllerAdvice
public class FileErrors {

	@ExceptionHandler(FileRejectedException.class)
	public ResponseEntity<Map<String, String>> rejected(FileRejectedException ex) {
		return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage(), "field", "file"));
	}

	@ExceptionHandler(MaxUploadSizeExceededException.class)
	public ResponseEntity<Map<String, String>> tooLarge(MaxUploadSizeExceededException ex) {
		return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE)
			.body(Map.of("error", "The file is larger than 10 MB.", "field", "file"));
	}
}
