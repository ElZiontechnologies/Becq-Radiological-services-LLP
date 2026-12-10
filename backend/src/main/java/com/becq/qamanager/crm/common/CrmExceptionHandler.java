package com.becq.qamanager.crm.common;

import java.util.LinkedHashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** Turns CRM errors into {"error", "field"}. Limited to this package so other modules keep their own handling. */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages = { "com.becq.qamanager.crm", "com.becq.qamanager.srf", "com.becq.qamanager.feedback" })
public class CrmExceptionHandler {

	private static final Logger log = LoggerFactory.getLogger(CrmExceptionHandler.class);

	@ExceptionHandler
	ResponseEntity<Map<String, Object>> refused(ApiException ex) {
		return body(ex.status(), ex.getMessage(), ex.field());
	}

	@ExceptionHandler(HttpMessageNotReadableException.class)
	ResponseEntity<Map<String, Object>> unreadable() {
		return body(HttpStatus.BAD_REQUEST, "Some values could not be read. Check the dates and numbers.", null);
	}

	@ExceptionHandler({ MethodArgumentTypeMismatchException.class, MissingServletRequestParameterException.class })
	ResponseEntity<Map<String, Object>> badParameter() {
		return body(HttpStatus.BAD_REQUEST, "The link or filter is not valid.", null);
	}

	/** Two people saved at the same moment and the database refused the second save. */
	@ExceptionHandler
	ResponseEntity<Map<String, Object>> constraint(DataIntegrityViolationException ex) {
		String detail = String.valueOf(ex.getMostSpecificCause().getMessage());
		if (detail.contains("equipment_serial_modality_uq")) {
			return body(HttpStatus.CONFLICT, "This serial number is already registered for this modality", "serialNo");
		}
		if (detail.contains("service_request_item_ulr_uq")) {
			return body(HttpStatus.CONFLICT, "This ULR number is already used on another report", "ulrNo");
		}
		if (detail.contains("client_name_gstin_uq") || detail.contains("client_name_city_uq")) {
			return body(HttpStatus.CONFLICT, "This client is already registered", "name");
		}
		log.error("CRM save refused by the database", ex);
		return body(HttpStatus.CONFLICT, "This could not be saved because it conflicts with existing records.", null);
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
