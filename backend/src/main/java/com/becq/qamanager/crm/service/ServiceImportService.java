package com.becq.qamanager.crm.service;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientForm;
import com.becq.qamanager.crm.client.ClientImportService;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.LooseRow;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.SameNameClient;
import com.becq.qamanager.crm.equipment.DueCalculator;
import com.becq.qamanager.crm.equipment.EquipmentForm;
import com.becq.qamanager.crm.equipment.EquipmentService;
import com.becq.qamanager.crm.equipment.ImportMapper;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings a ULR register in from Excel: one row per machine on a request, as BECQ's ULR sheet. Each row, in its own
 * transaction (a bad row never blocks or half-saves another; a dry run rolls back):
 * <ol>
 * <li>finds the client by name (and city; when several fit, the one that has the machine, else the one the user chose,
 * see {@link SameNameClient}), or registers it through {@link ClientService#create}, and fills what the
 * client has empty (licensee, contact, email, eLORA ID) from the row;</li>
 * <li>finds the machine by serial number, or registers it through {@link EquipmentService#create};</li>
 * <li>finds the hospital's request of that date, or opens one (rows of one visit share one request); every request
 * carries the hospital's one SRF number, which the sheet's SRF sets only when the hospital has none yet;</li>
 * <li>adds the machine to it: with a ULR number it is a report issued, with its test date, result and recalibration
 * date, and a passed test that is the machine's newest moves the machine's QA dates; without one it is pending.</li>
 * </ol>
 * A ULR number that is already in the register is reported as a duplicate and left out. Rows are never updated.
 * A row refused for a value it can do without says {@code canAdd}; sent with {@code _mode = loose} it is added without it.
 */
@Service
public class ServiceImportService {

	private static final int MAX_ROWS = 2000;
	private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");

	private final ClientService clients;
	private final ClientImportService clientImport;
	private final EquipmentService equipment;
	private final ClientSrf srf;
	private final CrmAudit audit;
	private final QaDates dates;
	private final JdbcClient jdbc;
	private final TransactionTemplate perRow;

	public ServiceImportService(ClientService clients, ClientImportService clientImport, EquipmentService equipment, ClientSrf srf,
			CrmAudit audit, QaDates dates, JdbcClient jdbc, PlatformTransactionManager transactions) {
		this.clients = clients;
		this.clientImport = clientImport;
		this.equipment = equipment;
		this.srf = srf;
		this.audit = audit;
		this.dates = dates;
		this.jdbc = jdbc;
		this.perRow = new TransactionTemplate(transactions);
	}

	public Map<String, Object> importRows(List<Map<String, String>> rows, boolean dryRun, SessionUser user) {
		// A row can register a client and a machine as well as the request.
		Access.require(user, Access.REQUEST_EDIT);
		Access.require(user, Access.CLIENT_EDIT);
		Access.require(user, Access.EQUIPMENT_EDIT);
		if (rows == null || rows.isEmpty() || rows.stream().anyMatch(Objects::isNull)) {
			throw ApiException.invalid("rows", "There are no rows to import");
		}
		if (rows.size() > MAX_ROWS) {
			throw ApiException.invalid("rows", "Import at most " + MAX_ROWS + " rows at a time");
		}
		Set<String> seenUlrs = new HashSet<>();
		List<Map<String, Object>> results = new ArrayList<>();
		int valid = 0;
		int duplicates = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			Map<String, String> row = fields(rows.get(i));
			List<String> notes = new ArrayList<>();
			if ("loose".equals(rows.get(i).get("_mode"))) {
				row = Objects.requireNonNullElse(loose(row, seenUlrs, user, notes), row);
			}
			String error = importRow(row, seenUlrs, dryRun, user, result);
			if (error != null && dryRun && !result.containsKey("duplicate") && loose(row, seenUlrs, user, notes) != null) {
				result.put("canAdd", true);
			}
			if (!notes.isEmpty()) {
				if (result.get("notes") instanceof List<?> more) {
					more.forEach(note -> notes.add(note.toString()));
				}
				result.put("notes", notes);
			}
			result.put("ok", error == null);
			if (Boolean.TRUE.equals(result.get("duplicate"))) {
				duplicates++;
			}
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
		summary.put("duplicates", duplicates);
		summary.put("imported", dryRun ? 0 : valid);
		summary.put("updated", 0);
		return summary;
	}

	/**
	 * What a row can do without. Not the QA result: a blank one counts as a pass, which a wrong one must not. Not the
	 * city: it tells two hospitals with one name apart.
	 */
	private static final Map<String, String> OPTIONAL = optional();

	private static Map<String, String> optional() {
		Map<String, String> optional = new LinkedHashMap<>();
		String[][] fields = { { "srf", "SRF no." }, { "requestDate", "Request date" }, { "address", "Address" }, { "district", "District" },
				{ "state", "State" }, { "pin", "Pincode" }, { "reportDate", "QA report date" }, { "make", "Make" }, { "model", "Model" },
				{ "testDate", "QA test done date" }, { "recalibration", "Recalibration date" } };
		for (String[] field : fields) {
			optional.put(field[0], field[1]);
		}
		return optional;
	}

	private Map<String, String> loose(Map<String, String> row, Set<String> seenUlrs, SessionUser user, List<String> notes) {
		return LooseRow.of(row, OPTIONAL, r -> importRow(r, new HashSet<>(seenUlrs), true, user, new HashMap<>()), notes);
	}

	/** Cells that mean "nothing here". */
	private static final java.util.regex.Pattern BLANK = java.util.regex.Pattern
		.compile("[-–—._\\s/]*|(?i)n\\s*/?\\s*a|nil|none|null|not\\s*available");

	/** The page's field keys with tidy values; the client's address the way the client import tidies it. */
	static Map<String, String> fields(Map<String, String> row) {
		Map<String, String> f = new LinkedHashMap<>();
		row.forEach((key, value) -> {
			String clean = value == null ? null : value.replaceAll("\\s+", " ").strip();
			if (key != null && clean != null && !BLANK.matcher(clean).matches()) {
				f.putIfAbsent(key, clean);
			}
		});
		ClientImportService.tidy(f);
		return f;
	}

	record Machine(long id, long clientId, String clientName, int frequency, boolean decommissioned) {
	}

	record Request(long id, String number, long clientId, String status) {
	}

	/** Returns the reason the row is refused, or null when it is fine. */
	private String importRow(Map<String, String> f, Set<String> seenUlrs, boolean dryRun, SessionUser user,
			Map<String, Object> result) {
		try {
			String clientName = f.get("client");
			String serial = f.get("serial");
			String ulr = f.get("ulrNo");
			result.put("srf", f.get("srf"));
			result.put("ulrNo", ulr);
			result.put("clientName", clientName);
			result.put("serialNo", serial);
			if (clientName == null) {
				return "Institute name is missing";
			}
			if (serial == null) {
				return "Serial number is missing";
			}
			if (ulr != null) {
				Checks.text(ulr, 60, "ulrNo", "ULR number");
				String key = ulr.toUpperCase(Locale.ROOT);
				if (seenUlrs.contains(key)) {
					return "This ULR number appears twice in the file";
				}
				String usedOn = ulrUsedOn(ulr);
				if (usedOn != null) {
					seenUlrs.add(key);
					result.put("duplicate", true);
					result.put("existing", ulr + " · " + usedOn);
					result.put("updateError", "Rows already in the ULR register are not changed from a file");
					return "This ULR number is already in the register on " + usedOn;
				}
			}
			perRow.executeWithoutResult(status -> {
				save(f, user, result);
				if (dryRun) {
					status.setRollbackOnly();
				}
			});
			if (ulr != null) {
				seenUlrs.add(ulr.toUpperCase(Locale.ROOT));
			}
			return null;
		}
		catch (IllegalArgumentException | ApiException ex) {
			return ex.getMessage();
		}
		catch (DataIntegrityViolationException ex) {
			return "This row conflicts with an existing record";
		}
	}

	private void save(Map<String, String> f, SessionUser user, Map<String, Object> result) {
		String ulr = f.get("ulrNo");
		LocalDate testDate = past(ImportMapper.date(f.get("testDate"), "QA test done date"), "QA test done date");
		LocalDate reportDate = past(reportDate(f.get("reportDate")), "QA report date");
		LocalDate recalibration = ImportMapper.date(f.get("recalibration"), "Recalibration date");
		LocalDate requestDate = past(ImportMapper.date(f.get("requestDate"), "Request date"), "Request date");
		boolean undated = requestDate == null && testDate == null && reportDate == null;
		if (requestDate == null) {
			requestDate = Objects.requireNonNullElse(testDate, Objects.requireNonNullElse(reportDate, dates.today()));
		}
		String qaResult = result(f.get("qaResult"));

		long clientId = client(f, user, result);
		clientImport.fillDetails(clientId, f, user, result);
		Machine machine = machine(f, clientId, user, result);
		Request request = request(f.get("srf"), requestDate, clientId, user, result);
		boolean onRequest = jdbc.sql("SELECT count(*) FROM service_request_item WHERE request_id = :r AND equipment_id = :e AND service_type = 'QA_TEST'")
			.param("r", request.id())
			.param("e", machine.id())
			.query(Long.class)
			.single() > 0;
		if (onRequest) {
			throw new IllegalArgumentException("Machine " + f.get("serial") + " is already on " + request.number()
					+ " of this request date. A later year's ULR needs its own request date");
		}
		if (ulr == null) {
			refuseOpenElsewhere(machine.id(), f.get("serial"));
			jdbc.sql("INSERT INTO service_request_item (request_id, equipment_id, service_type) VALUES (:r, :e, 'QA_TEST')")
				.param("r", request.id())
				.param("e", machine.id())
				.update();
		}
		else {
			if (undated) {
				// The newest date is the machine's current ULR, so an old one must not pass for today's unnoticed.
				note(result, "No date in this row: the ULR is taken as issued today");
			}
			LocalDate issued = reportDate != null ? reportDate : testDate != null ? testDate : requestDate;
			LocalDate due = recalibration != null ? recalibration
					: "PASS".equals(qaResult) ? DueCalculator.nextDue(testDate, equipment.qaFrequencyMonths()) : null;
			jdbc.sql("""
					INSERT INTO service_request_item (request_id, equipment_id, service_type, item_status, ulr_no, report_date,
					                                  test_date, qa_result, next_due_date)
					VALUES (:r, :e, 'QA_TEST', 'REPORT_ISSUED', :ulr, :issued, :test, :result, :due)""")
				.param("r", request.id())
				.param("e", machine.id())
				.param("ulr", ulr)
				.param("issued", issued)
				.param("test", testDate, java.sql.Types.DATE)
				.param("result", testDate == null && f.get("qaResult") == null ? null : qaResult, java.sql.Types.VARCHAR)
				.param("due", due, java.sql.Types.DATE)
				.update();
			if (testDate != null && !machine.decommissioned()) {
				equipment.applyQaResult(machine.id(), testDate, qaResult, user);
				if (recalibration != null && "PASS".equals(qaResult)) {
					// The sheet's own recalibration date, when this test is the machine's newest. A machine is due whole
					// months after its test, so the date is kept as that many months, never later than the sheet's.
					int months = months(testDate, recalibration);
					LocalDate kept = DueCalculator.nextDue(testDate, months);
					if (kept.isBefore(recalibration.minusDays(1))) {
						note(result, "Due " + kept.format(DAY) + " (" + months + " months after the test), not " + recalibration.format(DAY));
					}
					jdbc.sql("""
							UPDATE equipment SET next_due_date = :due, qa_frequency_months = :months
							WHERE id = :id AND last_qa_date = :test""")
						.param("due", kept)
						.param("months", months)
						.param("id", machine.id())
						.param("test", testDate)
						.update();
				}
			}
			result.put("reportStatus", "issued");
		}
		settle(request, user);
		audit.record(user, "IMPORT", CrmAudit.REQUEST, request.id(),
				Map.of("serialNo", f.get("serial"), "ulrNo", Objects.requireNonNullElse(ulr, "")));
	}

	private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

	private static void note(Map<String, Object> result, String text) {
		List<Object> notes = new ArrayList<>(result.get("notes") instanceof List<?> more ? more : List.of());
		notes.add(text);
		result.put("notes", notes);
	}

	/** The most whole months after the test that are due no later than the recalibration date. */
	private static int months(LocalDate testDate, LocalDate recalibration) {
		int months = 0;
		while (months < 60 && !DueCalculator.nextDue(testDate, months + 1).isAfter(recalibration)) {
			months++;
		}
		if (months == 0 || recalibration.isAfter(testDate.plusMonths(61))) {
			throw new IllegalArgumentException("Recalibration date " + recalibration.format(DAY)
					+ " should be 1 to 60 months after the QA test done date");
		}
		return months;
	}

	/** "Done", "Yes", "Issued" in a report column are not dates: the report date then comes from the test date. */
	private static LocalDate reportDate(String text) {
		if (text == null || !text.matches(".*\\d.*")) {
			return null;
		}
		return ImportMapper.date(text, "QA report date");
	}

	private static LocalDate past(LocalDate date, String label) {
		if (date != null && date.isAfter(LocalDate.now(INDIA))) {
			throw new IllegalArgumentException(label + " can't be in the future");
		}
		return date;
	}

	private static String result(String text) {
		if (text == null) {
			return "PASS";
		}
		String letters = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
		if (letters.contains("fail") || letters.equals("f") || letters.equals("notok")) {
			return "FAIL";
		}
		if (letters.contains("pass") || letters.equals("p") || letters.equals("ok") || letters.equals("yes")) {
			return "PASS";
		}
		throw new IllegalArgumentException("QA result \"" + text + "\" should be Pass or Fail");
	}

	/** The office's folder called Hospital, where a client first met in a service sheet goes. There is no built-in one. */
	private String hospitalFolder(String client) {
		return jdbc.sql("SELECT code FROM client_folder WHERE lower(name) = 'hospital' ORDER BY id LIMIT 1")
			.query(String.class)
			.optional()
			.orElseThrow(() -> new IllegalArgumentException("\"" + client + "\" is a new client and there is no Hospital folder "
					+ "to put it in. Add a Hospital folder, or the client, on the Client Dashboard first"));
	}

	/** The active client of this name (in this city, when several share it), or a new one from the row. */
	private long client(Map<String, String> f, SessionUser user, Map<String, Object> result) {
		List<Long> ids = jdbc.sql("""
				SELECT id FROM client
				WHERE active AND name_norm = :name
				  AND (CAST(:city AS text) IS NULL OR lower(city) = lower(:city)
				       OR NOT EXISTS (SELECT 1 FROM client o WHERE o.active AND o.name_norm = :name AND lower(o.city) = lower(:city)))
				ORDER BY id""")
			.param("name", Checks.normName(f.get("client")))
			.param("city", f.get("city"), java.sql.Types.VARCHAR)
			.query(Long.class)
			.list();
		if (ids.size() > 1) {
			List<Long> owners = jdbc.sql("SELECT DISTINCT client_id FROM equipment WHERE serial_norm = :serial AND client_id IN (:ids)")
				.param("serial", Checks.normSerial(f.get("serial")))
				.param("ids", ids)
				.query(Long.class)
				.list();
			return owners.size() == 1 ? owners.getFirst() : SameNameClient.chosen(jdbc, ids, f.get("client"), f, result);
		}
		if (!ids.isEmpty()) {
			return ids.getFirst();
		}
		Map<String, Object> saved = clients.create(new ClientForm(f.get("client"), hospitalFolder(f.get("client")), null, null, f.get("address"),
				f.get("city"), f.get("district"), f.get("state"), f.get("pin"), null, null, null, null, null, null, null, null,
				List.of()), user);
		result.put("newClient", true);
		return ((Number) saved.get("id")).longValue();
	}

	/** The machine with this serial number (and modality, when given), or a new one for the client. */
	private Machine machine(Map<String, String> f, long clientId, SessionUser user, Map<String, Object> result) {
		String modality = f.get("modality") == null ? null : ImportMapper.modality(f.get("modality"));
		List<Machine> found = jdbc.sql("""
				SELECT e.id, e.client_id, c.name, e.qa_frequency_months, e.status
				FROM equipment e JOIN client c ON c.id = e.client_id
				WHERE e.serial_norm = :serial AND (CAST(:modality AS text) IS NULL OR e.modality = :modality)
				ORDER BY (e.client_id = :clientId) DESC, e.id
				LIMIT 2""")
			.param("serial", Checks.normSerial(f.get("serial")))
			.param("modality", modality, java.sql.Types.VARCHAR)
			.param("clientId", clientId)
			.query((rs, n) -> new Machine(rs.getLong("id"), rs.getLong("client_id"), rs.getString("name"),
					rs.getInt("qa_frequency_months"), "DECOMMISSIONED".equals(rs.getString("status"))))
			.list();
		if (!found.isEmpty()) {
			Machine machine = found.getFirst();
			if (machine.clientId() != clientId) {
				throw new IllegalArgumentException("Machine " + f.get("serial") + " is registered to " + machine.clientName()
						+ ", not to " + f.get("client"));
			}
			return machine;
		}
		if (modality == null) {
			throw new IllegalArgumentException("Machine " + f.get("serial") + " is not registered: add an Equipment column");
		}
		long id = equipment.create(new EquipmentForm(clientId, null, modality, f.get("make"), f.get("model"),
				f.get("serial"), null, "NOT_YET_APPLIED", null, null, null, null, null, null, null, null, null, null,
				"IN_SERVICE"), user);
		result.put("newMachine", true);
		int frequency = jdbc.sql("SELECT qa_frequency_months FROM equipment WHERE id = :id").param("id", id).query(Integer.class).single();
		return new Machine(id, clientId, f.get("client"), frequency, false);
	}

	/**
	 * The hospital's request of this date (rows of one visit share it), or a new one. Every request carries the
	 * hospital's one SRF number: the one it already has, else the sheet's, else the next from the series.
	 */
	private Request request(String sheetSrf, LocalDate date, long clientId, SessionUser user, Map<String, Object> result) {
		if (sheetSrf != null) {
			Checks.text(sheetSrf, 30, "srf", "SRF number");
		}
		String number = srf.forImport(clientId, srf.inOurFormat(sheetSrf, date), date);
		result.put("srf", number);
		Request existing = jdbc.sql("""
				SELECT id, request_no, client_id, status FROM service_request
				WHERE client_id = :clientId AND request_date = :date AND status IN ('NEW', 'IN_PROGRESS', 'COMPLETED')
				ORDER BY (notes = 'Imported from the ULR register') DESC, id
				LIMIT 1
				FOR UPDATE""")
			.param("clientId", clientId)
			.param("date", date)
			.query((rs, n) -> new Request(rs.getLong("id"), rs.getString("request_no"), rs.getLong("client_id"),
					rs.getString("status")))
			.optional()
			.orElse(null);
		if (existing != null) {
			return existing;
		}
		clients.requireActive(clientId);
		long id = jdbc.sql("""
				INSERT INTO service_request (request_no, request_date, client_id, priority, notes, created_by)
				VALUES (:number, :date, :clientId, 'NORMAL', 'Imported from the ULR register', :userId)
				RETURNING id""")
			.param("number", number)
			.param("date", date)
			.param("clientId", clientId)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		audit.record(user, "CREATE", CrmAudit.REQUEST, id, Map.of("requestNo", number, "imported", true));
		result.put("newRequest", true);
		return new Request(id, number, clientId, "NEW");
	}

	private void refuseOpenElsewhere(long equipmentId, String serial) {
		jdbc.sql("""
				SELECT r.request_no FROM service_request_item i JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id = :id AND i.service_type = 'QA_TEST'
				  AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS') AND i.item_status IN ('PENDING', 'IN_PROGRESS')
				LIMIT 1""")
			.param("id", equipmentId)
			.query(String.class)
			.optional()
			.ifPresent(open -> {
				throw new IllegalArgumentException("Machine " + serial + " is already waiting for QA on " + open);
			});
	}

	/** Completed when every machine has its report, in progress when some have, new when none has. */
	private void settle(Request request, SessionUser user) {
		Map<String, Object> counts = jdbc.sql("""
				SELECT count(*) AS total, count(*) FILTER (WHERE item_status IN ('REPORT_ISSUED', 'NOT_TESTED')) AS done,
				       max(report_date) AS last_report
				FROM service_request_item WHERE request_id = :id""")
			.param("id", request.id())
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("total", rs.getLong("total"));
				m.put("done", rs.getLong("done"));
				m.put("last", rs.getObject("last_report", LocalDate.class));
				return m;
			})
			.single();
		long total = (long) counts.get("total");
		long done = (long) counts.get("done");
		String status = done == total ? "COMPLETED" : done > 0 ? "IN_PROGRESS" : "NEW";
		if (status.equals(request.status()) && !"COMPLETED".equals(status)) {
			return;
		}
		LocalDate last = (LocalDate) counts.get("last");
		OffsetDateTime completedAt = "COMPLETED".equals(status) && last != null
				? last.atTime(12, 0).atZone(INDIA).toOffsetDateTime() : null;
		jdbc.sql("""
				UPDATE service_request SET status = :status,
				    completed_at = CASE WHEN :status = 'COMPLETED' THEN coalesce(CAST(:completedAt AS timestamptz), completed_at, now()) END,
				    updated_at = now()
				WHERE id = :id""")
			.param("status", status)
			.param("completedAt", completedAt, java.sql.Types.TIMESTAMP_WITH_TIMEZONE)
			.param("id", request.id())
			.update();
		if (!status.equals(request.status())) {
			audit.record(user, "STATUS", CrmAudit.REQUEST, request.id(), Map.of("from", request.status(), "to", status));
		}
	}

	private String ulrUsedOn(String ulr) {
		return jdbc.sql("""
				SELECT r.request_no FROM service_request_item i JOIN service_request r ON r.id = i.request_id
				WHERE upper(i.ulr_no) = upper(:ulr) LIMIT 1""")
			.param("ulr", ulr)
			.query(String.class)
			.optional()
			.orElse(null);
	}
}
