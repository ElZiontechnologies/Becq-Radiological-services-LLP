package com.becq.qamanager.crm.equipment;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings machines in from Excel. Every row runs through the same {@link EquipmentService#create} as the form, in its
 * own transaction: a bad row never blocks or half-saves another. A dry run does the same work and rolls it back,
 * so "Ready" really means the row would be saved.
 */
@Service
public class EquipmentImportService {

	private static final int MAX_ROWS = 2000;

	private final EquipmentService equipment;
	private final JdbcClient jdbc;
	private final TransactionTemplate perRow;

	public EquipmentImportService(EquipmentService equipment, JdbcClient jdbc, PlatformTransactionManager transactions) {
		this.equipment = equipment;
		this.jdbc = jdbc;
		this.perRow = new TransactionTemplate(transactions);
	}

	public Map<String, Object> importRows(List<Map<String, String>> rows, boolean dryRun, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		if (rows == null || rows.isEmpty() || rows.stream().anyMatch(Objects::isNull)) {
			throw ApiException.invalid("rows", "There are no rows to import");
		}
		if (rows.size() > MAX_ROWS) {
			throw ApiException.invalid("rows", "Import at most " + MAX_ROWS + " rows at a time");
		}
		Set<String> seen = new HashSet<>();
		List<Map<String, Object>> results = new ArrayList<>();
		int valid = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			String error = importRow(ImportMapper.fields(rows.get(i)), seen, dryRun, user, result);
			result.put("ok", error == null);
			if (error == null) {
				valid++;
			}
			else {
				result.put("error", error);
			}
			results.add(result);
		}
		Map<String, Object> summary = new LinkedHashMap<>();
		summary.put("rows", results);
		summary.put("valid", valid);
		summary.put("invalid", rows.size() - valid);
		summary.put("imported", dryRun ? 0 : valid);
		return summary;
	}

	/** Returns the reason the row is refused, or null when it is fine. */
	private String importRow(Map<String, String> fields, Set<String> seen, boolean dryRun, SessionUser user,
			Map<String, Object> result) {
		try {
			result.put("serialNo", fields.get("serial"));
			String modality = ImportMapper.modality(fields.get("modality"));
			result.put("modality", modality);
			String serial = ImportMapper.serial(fields);
			String key = modality + "|" + Checks.normSerial(serial);
			if (seen.contains(key)) {
				return "This serial number and modality appear twice in the file";
			}
			EquipmentForm form = form(fields, modality, serial);
			perRow.executeWithoutResult(status -> {
				equipment.create(form, user);
				if (dryRun) {
					status.setRollbackOnly();
				}
			});
			// Only now: a refused row must not make a later row with the same serial look like a repeat.
			seen.add(key);
			return null;
		}
		catch (IllegalArgumentException | ApiException ex) {
			return ex.getMessage();
		}
		catch (DataIntegrityViolationException ex) {
			return "This row conflicts with an existing record";
		}
	}

	private EquipmentForm form(Map<String, String> fields, String modality, String serial) {
		String licence = fields.get("licence");
		return new EquipmentForm(clientId(fields.get("client")), null, modality, fields.get("make"), fields.get("model"),
				serial, null, ImportMapper.aerbStatus(fields.get("aerbStatus"), licence != null), licence,
				fields.get("tube"), number(fields.get("kvp"), "kVp"), number(fields.get("ma"), "mA"), null, null,
				fields.get("room"), ImportMapper.date(fields.get("installationDate"), "Installation date"),
				ImportMapper.date(fields.get("lastQa"), "Last QA date"), months(fields.get("frequency")),
				ImportMapper.status(fields.get("status")));
	}

	private static BigDecimal number(String text, String label) {
		if (text == null) {
			return null;
		}
		try {
			return new BigDecimal(text.replace(",", "").strip());
		}
		catch (NumberFormatException ex) {
			throw new IllegalArgumentException(label + " \"" + text + "\" is not a number");
		}
	}

	private static Integer months(String text) {
		if (text == null) {
			return null;
		}
		String digits = text.replaceAll("(?i)\\s*months?$", "").strip();
		if (!digits.matches("\\d{1,3}")) {
			throw new IllegalArgumentException("QA frequency \"" + text + "\" is not a number of months");
		}
		return Integer.valueOf(digits);
	}

	private long clientId(String text) {
		if (text == null) {
			throw new IllegalArgumentException("Client is missing");
		}
		List<Long> ids = jdbc.sql("""
				SELECT id
				FROM client
				WHERE active AND (upper(client_code) = upper(:code) OR name_norm = :name)
				LIMIT 2""")
			.param("code", text.strip())
			.param("name", Checks.normName(text))
			.query(Long.class)
			.list();
		if (ids.isEmpty()) {
			throw new IllegalArgumentException("No active client is called \"" + text + "\"");
		}
		if (ids.size() > 1) {
			throw new IllegalArgumentException("More than one client is called \"" + text + "\". Use the client code");
		}
		return ids.getFirst();
	}
}
