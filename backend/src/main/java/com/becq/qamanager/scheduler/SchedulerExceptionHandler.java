package com.becq.qamanager.scheduler;

import java.util.LinkedHashMap;
import java.util.Map;

import com.becq.qamanager.crm.common.ApiException;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** Same {"error", "field"} shape as the CRM modules, whose handler covers only their own package. */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages = "com.becq.qamanager.scheduler")
class SchedulerExceptionHandler {

	@ExceptionHandler
	ResponseEntity<Map<String, Object>> refused(ApiException ex) {
		return body(ex.status(), ex.getMessage(), ex.field());
	}

	@ExceptionHandler
	ResponseEntity<Map<String, Object>> unreadable(HttpMessageNotReadableException ex) {
		return body(HttpStatus.BAD_REQUEST, "Some values could not be read. Check the dates and numbers.", null);
	}

	@ExceptionHandler({ MethodArgumentTypeMismatchException.class, MissingServletRequestParameterException.class })
	ResponseEntity<Map<String, Object>> badParameter(Exception ex) {
		return body(HttpStatus.BAD_REQUEST, "The link or filter is not valid.", null);
	}

	private static ResponseEntity<Map<String, Object>> body(HttpStatus status, String message, String field) {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("error", message);
		if (field != null) {
			body.put("field", field);
		}
		return ResponseEntity.status(status).body(body);
	}
}
