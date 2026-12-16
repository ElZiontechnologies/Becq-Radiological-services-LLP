package com.becq.qamanager.crm.service;

import java.time.LocalDate;

import com.becq.qamanager.crm.common.NumberSeriesService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * A hospital's SRF number: given once, on its first request, and then carried by every request of that hospital,
 * whatever the machine, year or visit. Callers run inside a transaction; the client row is locked so two requests
 * saved at once for a new hospital still share one number.
 */
@Component
public class ClientSrf {

	private final JdbcClient jdbc;
	private final NumberSeriesService numbers;

	public ClientSrf(JdbcClient jdbc, NumberSeriesService numbers) {
		this.jdbc = jdbc;
		this.numbers = numbers;
	}

	/** The client's SRF, given now from the request series when it has none. */
	public String forClient(long clientId, LocalDate date) {
		String current = locked(clientId);
		return current != null ? current : save(clientId, freeNumber(date));
	}

	/** The SRF this client has, or the one it would be given on its first request, without giving it. */
	public String preview(long clientId, LocalDate date) {
		String given = jdbc.sql("SELECT srf_no FROM client WHERE id = :id")
			.param("id", clientId)
			.query(String.class)
			.optional()
			.orElse(null);
		if (given != null) {
			return given;
		}
		for (int skip = 0; skip < 1000; skip++) {
			String number = numbers.peek("REQUEST", date, skip);
			if (!heldByOther(-1, number)) {
				return number;
			}
		}
		throw new IllegalStateException("No free SRF number");
	}

	/**
	 * The client's SRF for a row imported from a sheet: the one it already has, else the sheet's own number (when
	 * no other hospital holds it), else the next one from the series.
	 */
	public String forImport(long clientId, String sheetSrf, LocalDate date) {
		String current = locked(clientId);
		if (current != null) {
			return current;
		}
		if (sheetSrf == null) {
			return save(clientId, freeNumber(date));
		}
		if (heldByOther(clientId, sheetSrf)) {
			throw new IllegalArgumentException("SRF " + sheetSrf + " belongs to another client");
		}
		return save(clientId, sheetSrf);
	}

	/**
	 * Once given, an SRF never changes, so a client that has one is read without a lock. One that has none is
	 * locked for update: call this before anything takes a share lock on the client row.
	 */
	private String locked(long clientId) {
		String given = jdbc.sql("SELECT srf_no FROM client WHERE id = :id")
			.param("id", clientId)
			.query(String.class)
			.optional()
			.orElse(null);
		if (given != null) {
			return given;
		}
		return jdbc.sql("SELECT srf_no FROM client WHERE id = :id FOR UPDATE")
			.param("id", clientId)
			.query(String.class)
			.optional()
			.orElse(null);
	}

	private String save(long clientId, String number) {
		jdbc.sql("UPDATE client SET srf_no = :n WHERE id = :id").param("n", number).param("id", clientId).update();
		return number;
	}

	private boolean heldByOther(long clientId, String number) {
		return jdbc.sql("""
				SELECT EXISTS (SELECT 1 FROM client WHERE upper(srf_no) = upper(:n) AND id <> :id)
				    OR EXISTS (SELECT 1 FROM service_request WHERE upper(request_no) = upper(:n) AND client_id <> :id)
				    OR EXISTS (SELECT 1 FROM srf WHERE upper(srf_no) = upper(:n) AND client_id IS DISTINCT FROM :id)""")
			.param("n", number)
			.param("id", clientId)
			.query(Boolean.class)
			.single();
	}

	/** The next number from the request series that no hospital holds yet (an imported SRF may already use one). */
	private String freeNumber(LocalDate date) {
		for (int tries = 0; tries < 1000; tries++) {
			String number = numbers.next("REQUEST", date);
			if (!heldByOther(-1, number)) {
				return number;
			}
		}
		throw new IllegalStateException("No free SRF number");
	}
}
