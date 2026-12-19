package com.becq.qamanager.crm.equipment;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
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
import com.becq.qamanager.crm.common.LooseRow;
import com.becq.qamanager.crm.common.NumberSeriesService;
import com.becq.qamanager.crm.common.SameNameClient;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings machines in from Excel. Every row runs through the same {@link EquipmentService#create} as the form, in its
 * own transaction: a bad row never blocks or half-saves another. A dry run does the same work and rolls it back,
 * so "Ready" really means the row would be saved.
 * <p>
 * A row whose serial number and modality are already registered is reported as a duplicate. The dry run also tries
 * updating that machine, so the page can offer "Update" only where it would work. A row sent with
 * {@code _mode = update} fills the machine's details from the file and keeps whatever the file leaves blank.
 * A row refused for a value a machine can do without says {@code canAdd}; sent with {@code _mode = loose} it is added
 * without that value.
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
		int created = 0;
		int updated = 0;
		int duplicates = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			boolean update = "update".equals(rows.get(i).get(MODE));
			// Taken out first: the mapper reads "_client" as the client's name.
			Map<String, String> sent = new LinkedHashMap<>(rows.get(i));
			String chosen = sent.remove(SameNameClient.KEY);
			Map<String, String> row = ImportMapper.fields(sent);
			if (chosen != null) {
				row.put(SameNameClient.KEY, chosen);
			}
			List<String> notes = new ArrayList<>();
			if ("loose".equals(rows.get(i).get(MODE))) {
				row = Objects.requireNonNullElse(loose(row, seen, user, notes), row);
			}
			String error = importRow(row, update, seen, dryRun, user, result);
			if (error != null && dryRun && !result.containsKey("duplicate") && loose(row, seen, user, notes) != null) {
				result.put("canAdd", true);
			}
			if (!notes.isEmpty()) {
				result.put("notes", notes);
			}
			result.put("ok", error == null);
			if (Boolean.TRUE.equals(result.get("duplicate"))) {
				duplicates++;
			}
			if (error == null) {
				valid++;
				if ("update".equals(result.get("action"))) {
					updated++;
				}
				else {
					created++;
				}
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
		summary.put("duplicates", duplicates);
		summary.put("imported", dryRun ? 0 : created);
		summary.put("updated", dryRun ? 0 : updated);
		return summary;
	}

	/** The row key the page sets when the user chose to update an already registered machine. */
	static final String MODE = "_mode";

	record Existing(long id, long clientId, String clientName) {
	}

	/** What a machine can be registered without. */
	private static final Map<String, String> OPTIONAL = optional();

	private static Map<String, String> optional() {
		Map<String, String> optional = new LinkedHashMap<>();
		String[][] fields = { { "make", "Make" }, { "model", "Model" }, { "aerbStatus", "AERB status" }, { "licence", "Licence / Reg. no." },
				{ "tube", "Tube serial" }, { "kvp", "Max kVp" }, { "ma", "Max mA" }, { "room", "Location" },
				{ "installationDate", "Installation date" }, { "lastQa", "Last QA date" }, { "frequency", "QA frequency" },
				{ "status", "Status" } };
		for (String[] field : fields) {
			optional.put(field[0], field[1]);
		}
		return optional;
	}

	private Map<String, String> loose(Map<String, String> row, Set<String> seen, SessionUser user, List<String> notes) {
		return LooseRow.of(row, OPTIONAL, r -> importRow(r, false, new HashSet<>(seen), true, user, new HashMap<>()), notes);
	}

	/** Returns the reason the row is refused, or null when it is fine. */
	private String importRow(Map<String, String> fields, boolean update, Set<String> seen, boolean dryRun,
			SessionUser user, Map<String, Object> result) {
		try {
			result.put("serialNo", fields.get("serial"));
			String modality = ImportMapper.modality(fields.get("modality"));
			result.put("modality", modality);
			String serial = ImportMapper.serial(fields);
			String key = modality + "|" + Checks.normSerial(serial);
			if (seen.contains(key)) {
				return "This serial number and modality appear twice in the file";
			}
			Existing existing = existing(modality, serial);
			if (existing != null) {
				seen.add(key);
				result.put("duplicate", true);
				result.put("existing", serial + " · " + existing.clientName());
				if (!update) {
					if (dryRun) {
						String updateError = attempt(() -> save(existing, fields, modality, serial, true, user));
						if (updateError != null) {
							result.put("updateError", updateError);
						}
					}
					return "This serial number is already registered for this modality (" + existing.clientName() + ")";
				}
				save(existing, fields, modality, serial, dryRun, user);
				result.put("action", "update");
				return null;
			}
			EquipmentForm form = form(fields, modality, serial, result);
			perRow.executeWithoutResult(status -> {
				equipment.create(form, user);
				if (dryRun) {
					status.setRollbackOnly();
				}
			});
			result.put("action", "create");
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

	/** Runs the work and returns why it was refused, or null. */
	private static String attempt(Runnable work) {
		try {
			work.run();
			return null;
		}
		catch (IllegalArgumentException | ApiException ex) {
			return ex.getMessage();
		}
		catch (DataIntegrityViolationException ex) {
			return "This row conflicts with an existing record";
		}
	}

	/** The registered machine with this serial number and modality: the same rule as the form's duplicate check. */
	private Existing existing(String modality, String serial) {
		return jdbc.sql("""
				SELECT e.id, e.client_id, c.name
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE e.serial_norm = :serial AND e.modality = :modality
				LIMIT 1""")
			.param("serial", Checks.normSerial(serial))
			.param("modality", modality)
			.query((rs, n) -> new Existing(rs.getLong("id"), rs.getLong("client_id"), rs.getString("name")))
			.optional()
			.orElse(null);
	}

	/** Updates a registered machine with the file's details, keeping what the file leaves blank. */
	private void save(Existing existing, Map<String, String> fields, String modality, String serial, boolean dryRun,
			SessionUser user) {
		if (fields.get("client") != null && !clientIds(fields.get("client")).contains(existing.clientId())) {
			throw new IllegalArgumentException("This machine is registered to " + existing.clientName()
					+ ", not to the client in the file");
		}
		perRow.executeWithoutResult(status -> {
			equipment.update(existing.id(), merged(equipment.get(existing.id()), fields, modality, serial), user);
			if (dryRun) {
				status.setRollbackOnly();
			}
		});
	}

	static EquipmentForm merged(Map<String, Object> now, Map<String, String> f, String modality, String serial) {
		String licence = or(f.get("licence"), text(now.get("licenceRegNo")));
		String aerbStatus = f.get("aerbStatus") == null && f.get("licence") == null ? text(now.get("aerbStatus"))
				: ImportMapper.aerbStatus(f.get("aerbStatus"), licence != null);
		LocalDate installed = f.get("installationDate") == null ? date(now.get("installationDate"))
				: ImportMapper.date(f.get("installationDate"), "Installation date");
		return new EquipmentForm(((Number) now.get("clientId")).longValue(), number(now.get("siteId")), modality,
				or(f.get("make"), text(now.get("make"))), or(f.get("model"), text(now.get("model"))), serial,
				text(now.get("aerbEquipmentId")), aerbStatus, licence, or(f.get("tube"), text(now.get("tubeSerial"))),
				f.get("kvp") == null ? decimal(now.get("maxKvp")) : number(f.get("kvp"), "kVp"),
				f.get("ma") == null ? decimal(now.get("maxMa")) : number(f.get("ma"), "mA"), decimal(now.get("maxMas")),
				decimal(now.get("ratedContinuousMa")), or(f.get("room"), text(now.get("room"))), installed,
				date(now.get("lastQaDate")),
				f.get("frequency") == null ? (Integer) now.get("qaFrequencyMonths") : months(f.get("frequency")),
				f.get("status") == null ? text(now.get("status")) : ImportMapper.status(f.get("status")));
	}

	private static String or(String fromFile, String stored) {
		return fromFile != null ? fromFile : stored;
	}

	private static String text(Object value) {
		return value == null ? null : value.toString();
	}

	private static LocalDate date(Object value) {
		return value == null ? null : LocalDate.parse(value.toString());
	}

	private static Long number(Object value) {
		return value == null ? null : ((Number) value).longValue();
	}

	private static BigDecimal decimal(Object value) {
		return value == null ? null : new BigDecimal(value.toString());
	}

	private EquipmentForm form(Map<String, String> fields, String modality, String serial, Map<String, Object> result) {
		String licence = fields.get("licence");
		return new EquipmentForm(clientId(fields, result), null, modality, fields.get("make"), fields.get("model"),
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

	private long clientId(Map<String, String> fields, Map<String, Object> result) {
		List<Long> ids = clientIds(fields.get("client"));
		return ids.size() == 1 ? ids.getFirst() : SameNameClient.chosen(jdbc, ids, fields.get("client"), fields, result);
	}

	/** The active clients with this code or name, at least one. */
	private List<Long> clientIds(String text) {
		if (text == null) {
			throw new IllegalArgumentException("Client is missing");
		}
		List<Long> ids = jdbc.sql("""
				SELECT id
				FROM client
				WHERE active AND (upper(client_code) = upper(:code) OR name_norm = :name)
				ORDER BY id""")
			.param("code", NumberSeriesService.clientId(text))
			.param("name", Checks.normName(text))
			.query(Long.class)
			.list();
		if (ids.isEmpty()) {
			throw new IllegalArgumentException("No active client is called \"" + text + "\"");
		}
		return ids;
	}
}
