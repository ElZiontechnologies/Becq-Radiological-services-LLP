package com.becq.qamanager.reports;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.reports.calculation.ReportEvaluator;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** JSON errors for the reports API: {@code {"error": "..."}}, plus {@code problems} or {@code fields} where useful. */
@RestControllerAdvice(basePackageClasses = ReportExceptionHandler.class)
class ReportExceptionHandler {

	@ExceptionHandler(ReportExceptions.NotFound.class)
	ResponseEntity<Map<String, Object>> notFound(ReportExceptions.NotFound e) {
		return error(HttpStatus.NOT_FOUND, e.getMessage());
	}

	@ExceptionHandler(ReportExceptions.Forbidden.class)
	ResponseEntity<Map<String, Object>> forbidden(ReportExceptions.Forbidden e) {
		return error(HttpStatus.FORBIDDEN, e.getMessage());
	}

	@ExceptionHandler(ReportExceptions.Conflict.class)
	ResponseEntity<Map<String, Object>> conflict(ReportExceptions.Conflict e) {
		return error(HttpStatus.CONFLICT, e.getMessage());
	}

	/** A ULR already used (the next ULR number was set too low) or a second amendment started at the same moment. */
	@ExceptionHandler(DuplicateKeyException.class)
	ResponseEntity<Map<String, Object>> duplicate(DuplicateKeyException e) {
		return error(HttpStatus.CONFLICT, "This conflicts with an existing report. If the ULR is already used, "
				+ "set the next ULR number in Report settings.");
	}

	@ExceptionHandler({ ReportExceptions.BadRequest.class, ReportEvaluator.InvalidReadingsException.class })
	ResponseEntity<Map<String, Object>> badRequest(RuntimeException e) {
		return error(HttpStatus.BAD_REQUEST, e.getMessage());
	}

	@ExceptionHandler(ReportExceptions.NotReady.class)
	ResponseEntity<Map<String, Object>> notReady(ReportExceptions.NotReady e) {
		return ResponseEntity.badRequest().body(Map.of("error", e.getMessage(), "problems", e.problems()));
	}

	@ExceptionHandler(MethodArgumentNotValidException.class)
	ResponseEntity<Map<String, Object>> invalid(MethodArgumentNotValidException e) {
		List<String> fields = e.getBindingResult().getFieldErrors().stream()
			.map(f -> f.getField() + ": " + f.getDefaultMessage())
			.toList();
		return ResponseEntity.badRequest().body(Map.of("error", "Some values are not valid", "fields", fields));
	}

	@ExceptionHandler({ HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class })
	ResponseEntity<Map<String, Object>> unreadable(Exception e) {
		return error(HttpStatus.BAD_REQUEST, "The request could not be read");
	}

	private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
		return ResponseEntity.status(status).body(Map.of("error", message));
	}
}
