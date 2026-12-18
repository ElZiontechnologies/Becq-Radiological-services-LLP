package com.becq.qamanager.config;

import java.util.Map;

import jakarta.validation.ConstraintViolationException;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * Bad input that any module can receive and that would otherwise be answered as a server error: a page number or
 * search text outside its limits, and a null character, which PostgreSQL will not store or search for. Modules that
 * handle their own database refusals keep doing so.
 */
@RestControllerAdvice
class BadInputHandler {

	@ExceptionHandler(ConstraintViolationException.class)
	ResponseEntity<Map<String, String>> outOfLimits() {
		return ResponseEntity.badRequest().body(Map.of("error", "The link or filter is not valid."));
	}

	@ExceptionHandler
	ResponseEntity<Map<String, String>> nullCharacter(DataIntegrityViolationException ex) {
		if (!String.valueOf(ex.getMostSpecificCause().getMessage()).contains("0x00")) {
			throw ex;
		}
		return ResponseEntity.badRequest().body(Map.of("error", "Some text has a character that cannot be used. Remove it and try again."));
	}
}
