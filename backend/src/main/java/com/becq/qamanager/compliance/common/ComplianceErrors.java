package com.becq.qamanager.compliance.common;

import java.util.HashMap;
import java.util.Map;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** {"error", "field"?} for Compliance errors. */
@RestControllerAdvice(basePackages = "com.becq.qamanager.compliance")
public class ComplianceErrors {

	@ExceptionHandler(ComplianceException.class)
	public ResponseEntity<Map<String, String>> handle(ComplianceException ex) {
		Map<String, String> body = new HashMap<>();
		body.put("error", ex.getMessage());
		if (ex.field() != null) {
			body.put("field", ex.field());
		}
		return ResponseEntity.status(ex.status()).body(body);
	}

	@ExceptionHandler(DuplicateKeyException.class)
	public ResponseEntity<Map<String, String>> duplicate(DuplicateKeyException ex) {
		return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "This record already exists"));
	}
}
