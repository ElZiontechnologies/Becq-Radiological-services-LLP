package com.becq.qamanager.vault;

import java.util.HashMap;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** {"error", "field"?} for Password Management errors. */
@RestControllerAdvice(basePackages = "com.becq.qamanager.vault")
public class VaultErrors {

	@ExceptionHandler(VaultException.class)
	public ResponseEntity<Map<String, String>> handle(VaultException ex) {
		Map<String, String> body = new HashMap<>();
		body.put("error", ex.getMessage());
		if (ex.field() != null) {
			body.put("field", ex.field());
		}
		return ResponseEntity.status(ex.status()).body(body);
	}
}
