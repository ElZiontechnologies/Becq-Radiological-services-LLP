package com.becq.qamanager.crm.client;

import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.service.ClientSrf;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings clients in from Excel. Every row runs through the same {@link ClientService#create} as the form (GSTIN, PIN,
 * duplicate names and every other check), in its own transaction: a bad row never blocks or half-saves another. A dry
 * run does the same work and rolls it back, so "Ready" really means the row would be saved.
 * <p>
 * A row naming a client that is already registered (same name and city, or same GSTIN) is reported as a duplicate. The
 * dry run also tries updating that client, so the page can offer "Update" only where it would work. A row sent with
 * {@code _mode = update} fills the client's details from the file and keeps whatever the file leaves blank. It keeps the
 * client's folder too, unless the row also carries {@code _move = 1}.
 * <p>
 * A row repeating an earlier row of the file is left out, unless it is sent with {@code _mode = again}: then it is added
 * as a client of its own.
 * <p>
 * SRF: a number in the file becomes the client's SRF in our own format ("001" is BRS/26/RN/0001), unless it has one.
 * <p>
 * Folders: an import opened inside a folder puts its new clients there; a row's Type cell decides only when the user
 * says so, or when the import was opened from All clients. A Type is matched to the folders by name (the office's own
 * folders too); one that names no folder is refused, never guessed into Hospital.
 */
@Service
public class ClientImportService {

	private static final int MAX_ROWS = 2000;

	/** Heading (lower case, without spaces, dots, dashes and brackets) → field. The eLORA sheet's headings are included. */
	private static final Map<String, String> FIELD_BY_HEADER = Map.ofEntries(
			Map.entry("name", "name"), Map.entry("client", "name"), Map.entry("clientname", "name"), Map.entry("hospital", "name"),
			Map.entry("hospitalname", "name"), Map.entry("type", "type"), Map.entry("clienttype", "type"),
			Map.entry("phone", "phone"), Map.entry("regmobileno", "phone"), Map.entry("hospitalphone", "phone"),
			Map.entry("email", "email"), Map.entry("mail", "email"), Map.entry("regmailid", "email"),
			Map.entry("address", "address"), Map.entry("city", "city"), Map.entry("district", "district"),
			Map.entry("state", "state"), Map.entry("pin", "pin"), Map.entry("pincode", "pin"), Map.entry("gstin", "gstin"),
			Map.entry("elora", "elora"), Map.entry("eloraid", "elora"), Map.entry("elorainstituteid", "elora"),
			Map.entry("inselorano", "elora"), Map.entry("inseloraid", "elora"), Map.entry("licensee", "rso"),
			Map.entry("rso", "rso"), Map.entry("rsoname", "rso"), Map.entry("rsoapprovalno", "rsoNo"), Map.entry("rsono", "rsoNo"),
			Map.entry("srf", "srf"), Map.entry("srfno", "srf"), Map.entry("srfnumber", "srf"), Map.entry("contact", "contact"), Map.entry("contactperson", "contact"), Map.entry("designation", "designation"),
			Map.entry("contactphone", "contactPhone"), Map.entry("contactmobile", "contactPhone"),
			Map.entry("conpermobileno", "contactPhone"), Map.entry("contactemail", "contactEmail"),
			Map.entry("contactmail", "contactEmail"), Map.entry("conpermailid", "contactEmail"));

	private static final Map<String, String> TYPE_BY_WORD = Map.of("hospital", "HOSPITAL", "diagnosticcentre", "DIAGNOSTIC_CENTRE",
			"diagnosticcenter", "DIAGNOSTIC_CENTRE", "scancentre", "DIAGNOSTIC_CENTRE", "dentalclinic", "DENTAL_CLINIC",
			"dental", "DENTAL_CLINIC", "lab", "LAB", "laboratory", "LAB", "other", "OTHER");

	/** The row key the page sets when the user chose to update an already registered client. */
	static final String MODE = "_mode";

	/** The row key the page sets when an updated client should also move to the row's folder. Without it the client stays put. */
	static final String MOVE = "_move";

	private final ClientService clients;
	private final ClientPlaces places;
	private final ClientSrf srf;
	private final QaDates dates;
	private final JdbcClient jdbc;
	private final TransactionTemplate perRow;

	public ClientImportService(ClientService clients, ClientPlaces places, ClientSrf srf, QaDates dates, JdbcClient jdbc,
			PlatformTransactionManager transactions) {
		this.clients = clients;
		this.places = places;
		this.srf = srf;
		this.dates = dates;
		this.jdbc = jdbc;
		this.perRow = new TransactionTemplate(transactions);
	}

	record Existing(long id, String code, String name, String type) {
	}

	/** The folders as they are now: a row's Type is matched to one of these by name or code. */
	record Folders(Map<String, String> byWord, Map<String, String> names) {

		static String plain(String text) {
			return text == null ? "" : text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
		}

		String name(String code) {
			return names.getOrDefault(code, code);
		}

		/** The folder a Type cell names, or null when there is no such folder. */
		String resolve(String text) {
			String exact = byWord.get(plain(text));
			if (exact != null) {
				return exact;
			}
			// "Multi speciality hospital" → Hospital: the built-in folder, or one the office made again with that name.
			String word = type(text);
			if (word == null) {
				return null;
			}
			return names.containsKey(word) ? word : byWord.get(plain(word));
		}
	}

	private Folders folders() {
		Map<String, String> byWord = new java.util.HashMap<>();
		Map<String, String> names = new LinkedHashMap<>();
		jdbc.sql("SELECT code, name FROM client_folder ORDER BY id").query((rs, n) -> {
			names.put(rs.getString("code"), rs.getString("name"));
			byWord.putIfAbsent(Folders.plain(rs.getString("name")), rs.getString("code"));
			byWord.putIfAbsent(Folders.plain(rs.getString("code")), rs.getString("code"));
			return null;
		}).list();
		return new Folders(byWord, names);
	}

	/** Which folder a row goes into, and what finds its city and state. */
	record Target(Folders folders, String into, boolean sheetType, ClientPlaces.Finder places) {

		/** The folder's code, or null when the row's Type names no folder. */
		String code(Map<String, String> f) {
			String typed = f.get("type");
			if (typed != null && sheetType) {
				return folders.resolve(typed);
			}
			// A blank Type from All clients is a hospital, while that folder is still there.
			return into != null ? into : folders.names().containsKey("HOSPITAL") ? "HOSPITAL" : folders.byWord().get("hospital");
		}
	}

	/** Every row by its own Type (blank is a hospital), as before folders could be chosen. */
	public Map<String, Object> importRows(List<Map<String, String>> rows, boolean dryRun, SessionUser user) {
		return importRows(rows, dryRun, null, true, user);
	}

	/**
	 * @param folder    the folder the import was opened in (its code), or null from All clients
	 * @param sheetType whether a row's Type cell decides its folder; when false (or the cell is blank) the row goes into
	 *                  {@code folder}. Without a folder the Type cell always decides, and a blank one means Hospital.
	 */
	public Map<String, Object> importRows(List<Map<String, String>> rows, boolean dryRun, String folder, boolean sheetType,
			SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		if (rows == null || rows.isEmpty() || rows.stream().anyMatch(Objects::isNull)) {
			throw ApiException.invalid("rows", "There are no rows to import");
		}
		if (rows.size() > MAX_ROWS) {
			throw ApiException.invalid("rows", "Import at most " + MAX_ROWS + " rows at a time");
		}
		Folders folders = folders();
		String into = folder == null || folder.isBlank() ? null : folder;
		if (into != null && !folders.names().containsKey(into)) {
			throw ApiException.invalid("folder", "This folder no longer exists. Open the Client Dashboard again");
		}
		Target target = new Target(folders, into, into == null || sheetType, places.open());
		Map<String, Integer> seen = new HashMap<>();
		List<Map<String, Object>> results = new ArrayList<>();
		int valid = 0;
		int created = 0;
		int updated = 0;
		int duplicates = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			boolean update = "update".equals(rows.get(i).get(MODE));
			boolean move = update && "1".equals(rows.get(i).get(MOVE));
			boolean again = "again".equals(rows.get(i).get(MODE));
			String error = importRow(fields(rows.get(i)), target, update, move, again, seen, dryRun, user, result);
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

	/** Starts the key of a column the office adds as its own: "x:Beds". */
	private static final String OWN = "x:";

	/** The row's own columns: label → value. */
	private static Map<String, String> own(Map<String, String> f) {
		Map<String, String> own = new LinkedHashMap<>();
		f.forEach((key, value) -> {
			if (key.startsWith(OWN)) {
				own.put(key.substring(OWN.length()), value);
			}
		});
		return own;
	}

	static Map<String, String> fields(Map<String, String> row) {
		Map<String, String> result = new LinkedHashMap<>();
		row.forEach((header, value) -> {
			String field = header == null ? null : header.startsWith(OWN) ? header
					: FIELD_BY_HEADER.get(header.toLowerCase(Locale.ROOT).replaceAll("[\\s._()/-]", ""));
			String clean = value == null ? null : value.replaceAll("\\s+", " ").strip();
			if (field != null && clean != null && !BLANK.matcher(clean).matches()) {
				result.putIfAbsent(field, clean);
			}
		});
		tidy(result);
		return result;
	}

	/** Cells that mean "nothing here". */
	private static final Pattern BLANK = Pattern.compile("[-–—._\\s/]*|(?i)n\\s*/?\\s*a|nil|none|null|not\\s*available");

	/**
	 * Puts the values sheets write in their own ways into the form the client form takes: no City column means the
	 * District, "600 001" is a PIN, the first of two phone numbers or emails, "TN" is Tamil Nadu, and a contact's
	 * number with no contact name is the hospital's.
	 */
	public static void tidy(Map<String, String> f) {
		if (f.get("city") == null && f.get("district") != null) {
			f.put("city", f.get("district"));
		}
		String pin = f.get("pin");
		if (pin != null) {
			String digits = pin.replaceAll("\\.0+$", "").replaceAll("\\D", "");
			if (digits.length() == 6) {
				f.put("pin", digits);
			}
		}
		for (String key : List.of("phone", "contactPhone")) {
			if (f.get(key) != null) {
				f.put(key, firstPhone(f.get(key)));
			}
		}
		for (String key : List.of("email", "contactEmail")) {
			if (f.get(key) != null) {
				Matcher m = EMAIL.matcher(f.get(key));
				if (m.find()) {
					f.put(key, m.group());
				}
			}
		}
		if (f.get("state") != null) {
			IndianStates.byName(f.get("state")).ifPresent(s -> f.put("state", s.name()));
		}
		if (f.get("contact") == null) {
			if (f.get("phone") == null && f.get("contactPhone") != null) {
				f.put("phone", f.remove("contactPhone"));
			}
			if (f.get("email") == null && f.get("contactEmail") != null) {
				f.put("email", f.remove("contactEmail"));
			}
			if (f.get("contactPhone") != null || f.get("contactEmail") != null) {
				f.put("contact", f.get("designation") != null ? f.get("designation") : "Contact person");
			}
		}
	}

	private static final Pattern EMAIL = Pattern.compile("[^@\\s,;/]+@[^@\\s,;/]+\\.[^@\\s,;/]+");

	/** "9876543210 / 9876543211" → the first number; a number Excel kept as 9876543210.0 loses the ".0". */
	private static String firstPhone(String text) {
		String value = text.replaceAll("^(\\d+)\\.0+$", "$1");
		if (value.length() <= 20 && !value.matches(".*\\d{6,}.*[,;/&].*\\d{6,}.*")) {
			return value;
		}
		for (String part : value.split("[,;/&]|\\s{2,}|\\bor\\b")) {
			if (part.replaceAll("\\D", "").length() >= 6) {
				return part.strip();
			}
		}
		return value;
	}

	/** The earlier row this one repeats, or null. Without a city the name alone tells the client, so it repeats any row with that name. */
	private static Integer repeated(Map<String, Integer> seen, String name, String city) {
		Integer row = seen.get(name + "|" + city);
		if (row == null) {
			row = seen.get(name + "|");
		}
		return row == null && city.isEmpty() ? seen.get(name) : row;
	}

	private static void remember(Map<String, Integer> seen, String name, String city, Map<String, Object> result) {
		seen.putIfAbsent(name, (Integer) result.get("row"));
		seen.putIfAbsent(name + "|" + city, (Integer) result.get("row"));
	}

	/** Gives the client the file's SRF number, in our format. One it already has stays. */
	private void giveSrf(long clientId, Map<String, String> f, boolean again, Map<String, Integer> seen, Map<String, Object> result) {
		String wanted = srf.inOurFormat(Checks.text(f.get("srf"), 30, "srf", "SRF number"), dates.today());
		if (wanted == null) {
			return;
		}
		String key = "srf|" + wanted.toUpperCase(Locale.ROOT);
		boolean taken = seen.containsKey(key);
		if (again && (taken || srf.heldByOther(clientId, wanted))) {
			return; // a double entry repeats the SRF too; this client gets its own with its first request
		}
		String given = srf.forImport(clientId, wanted, dates.today());
		result.put("srf", given);
		if (!given.equalsIgnoreCase(wanted)) {
			return;
		}
		if (taken) {
			throw new IllegalArgumentException("SRF " + wanted + " is on another client in the file");
		}
		// The same number, where an earlier import kept it as a column of the office's own.
		jdbc.sql("""
				DELETE FROM client_extra
				WHERE client_id = :id AND regexp_replace(lower(label), '[^a-z]', '', 'g') IN ('srf', 'srfno', 'srfnumber')""")
			.param("id", clientId)
			.update();
		if (!again) {
			seen.put(key, (Integer) result.get("row"));
		}
	}

	/** Saves the row as a new client; a dry run rolls it back. */
	private void add(Map<String, String> f, String folder, Target target, boolean again, Map<String, Integer> seen, boolean dryRun,
			SessionUser user, Map<String, Object> result) {
		result.put("folder", target.folders().name(folder));
		ClientForm form = target.places().fill(form(f, folder));
		place(form, result);
		perRow.executeWithoutResult(status -> {
			Map<String, Object> saved = clients.create(form, again, user);
			giveSrf((long) saved.get("id"), f, again, seen, result);
			result.put("clientCode", saved.get("clientCode"));
			if (dryRun) {
				status.setRollbackOnly();
				result.remove("clientCode");
			}
		});
	}

	/** Returns the reason the row is refused, or null when it is fine. */
	private String importRow(Map<String, String> f, Target target, boolean update, boolean move, boolean again,
			Map<String, Integer> seen, boolean dryRun, SessionUser user, Map<String, Object> result) {
		try {
			result.put("name", f.get("name"));
			result.put("city", f.get("city"));
			if (f.get("name") == null) {
				return "Name is missing";
			}
			String name = Checks.normName(f.get("name"));
			String city = Objects.requireNonNullElse(f.get("city"), "").toLowerCase(Locale.ROOT).strip();
			String folder = target.code(f);
			Integer first = again ? null : repeated(seen, name, city);
			if (first != null) {
				// The page offers to add it all the same, where that would work.
				if (dryRun && folder != null && attempt(() -> add(f, folder, target, true, seen, true, user, result)) == null) {
					result.put("repeatOf", first);
				}
				return "This client" + (city.isEmpty() ? "" : " and city") + " appear" + (city.isEmpty() ? "s" : "") + " twice in the file";
			}
			Existing existing = again ? null : existing(f);
			if (existing != null) {
				remember(seen, name, city, result);
				result.put("duplicate", true);
				result.put("existing", existing.code() + " · " + existing.name());
				result.put("clientCode", existing.code());
				// A registered client keeps its folder; it moves only when the user asked for it, row by row.
				result.put("currentFolder", target.folders().name(existing.type()));
				if (folder != null && !folder.equals(existing.type())) {
					result.put("folder", target.folders().name(folder));
				}
				String moveTo = move && folder != null ? folder : null;
				if (!update) {
					if (dryRun) {
						String updateError = attempt(() -> save(existing, f, null, target.places(), seen, true, user, result));
						if (updateError != null) {
							result.put("updateError", updateError);
						}
					}
					return "This client is already registered as " + existing.code();
				}
				save(existing, f, moveTo, target.places(), seen, dryRun, user, result);
				result.put("action", "update");
				if (moveTo != null && !moveTo.equals(existing.type())) {
					result.put("moved", true);
				}
				return null;
			}
			if (folder == null && f.get("type") == null) {
				return "This row has no Type. Fill it in, or import inside a folder";
			}
			if (folder == null) {
				result.put("unknownType", f.get("type"));
				return "\"" + f.get("type") + "\" is not a client type or folder. Create a folder with this name, or import inside a folder";
			}
			add(f, folder, target, again, seen, dryRun, user, result);
			result.put("action", "create");
			// Only now: a refused row must not make a later row with the same name look like a repeat.
			remember(seen, name, city, result);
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

	/**
	 * The registered client this row repeats: the same rule as the form's duplicate check (name with city or GSTIN).
	 * When the row or the registered client has no city, the name alone decides.
	 */
	private Existing existing(Map<String, String> f) {
		List<Existing> found = jdbc.sql("""
				SELECT id, client_code, name, type
				FROM client
				WHERE name_norm = :name
				  AND (:city = '' OR city = '' OR lower(city) = lower(:city)
				       OR (CAST(:gstin AS text) IS NOT NULL AND upper(gstin) = upper(:gstin)))
				ORDER BY (CAST(:gstin AS text) IS NOT NULL AND upper(gstin) = upper(:gstin)) IS TRUE DESC,
				         lower(city) = lower(:city) DESC, active DESC, id""")
			.param("name", Checks.normName(f.get("name")))
			.param("city", Objects.requireNonNullElse(f.get("city"), ""))
			.param("gstin", f.get("gstin"), Types.VARCHAR)
			.query((rs, n) -> new Existing(rs.getLong("id"), rs.getString("client_code"), rs.getString("name"),
					rs.getString("type")))
			.list();
		if (found.size() > 1 && f.get("city") == null && f.get("gstin") == null) {
			throw new IllegalArgumentException("More than one client is called \"" + f.get("name") + "\". Add the City to tell which one");
		}
		return found.isEmpty() ? null : found.getFirst();
	}

	/** The city and state the row is saved with, for the page to show before importing. */
	private static void place(ClientForm form, Map<String, Object> result) {
		result.put("city", Checks.blankToNull(form.city()));
		result.put("state", Checks.blankToNull(form.state()));
	}

	/** Updates a registered client with the file's details, keeping what the file leaves blank, and its folder unless moveTo. */
	private void save(Existing existing, Map<String, String> f, String moveTo, ClientPlaces.Finder places,
			Map<String, Integer> seen, boolean dryRun, SessionUser user, Map<String, Object> result) {
		perRow.executeWithoutResult(status -> {
			Map<String, Object> now = clients.get(existing.id(), user);
			ClientForm form = places.fill(merged(now, f, moveTo));
			place(form, result);
			clients.update(existing.id(), form, user);
			giveSrf(existing.id(), f, false, seen, result);
			if (dryRun) {
				status.setRollbackOnly();
			}
		});
	}

	/** The file's details over the stored ones. The folder stays as stored unless moveTo names another. */
	@SuppressWarnings("unchecked")
	static ClientForm merged(Map<String, Object> now, Map<String, String> f, String moveTo) {
		List<ClientForm.Contact> contacts = new ArrayList<>();
		for (Map<String, Object> c : (List<Map<String, Object>>) now.getOrDefault("contacts", List.of())) {
			contacts.add(new ClientForm.Contact(text(c.get("name")), text(c.get("designation")), text(c.get("phone")),
					text(c.get("email")), Boolean.TRUE.equals(c.get("isPrimary")), ((Number) c.get("id")).longValue()));
		}
		if (f.get("contact") != null) {
			String wanted = Checks.normName(f.get("contact"));
			int at = -1;
			for (int i = 0; i < contacts.size(); i++) {
				if (Checks.normName(contacts.get(i).name()).equals(wanted)) {
					at = i;
				}
			}
			if (at >= 0) {
				ClientForm.Contact old = contacts.get(at);
				contacts.set(at, new ClientForm.Contact(old.name(), or(f.get("designation"), old.designation()),
						or(f.get("contactPhone"), old.phone()), or(f.get("contactEmail"), old.email()), old.isPrimary(), old.id()));
			}
			else {
				contacts.add(new ClientForm.Contact(f.get("contact"), f.get("designation"), f.get("contactPhone"),
						f.get("contactEmail"), contacts.isEmpty(), null));
			}
		}
		return new ClientForm(text(now.get("name")), moveTo != null ? moveTo : text(now.get("type")),
				or(f.get("phone"), text(now.get("phone"))), or(f.get("email"), text(now.get("email"))),
				or(f.get("address"), text(now.get("address"))), or(f.get("city"), text(now.get("city"))),
				or(f.get("district"), text(now.get("district"))), or(f.get("state"), text(now.get("state"))),
				or(f.get("pin"), text(now.get("pin"))), or(f.get("gstin"), text(now.get("gstin"))),
				or(f.get("elora"), text(now.get("eloraInstituteId"))), or(f.get("rso"), text(now.get("rsoName"))),
				or(f.get("rsoNo"), text(now.get("rsoApprovalNo"))), text(now.get("nabhStatus")), text(now.get("nabhNo")),
				date(now.get("nabhValidUntil")), date(now.get("nabhNextAssessment")), contacts, own(f));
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

	private static ClientForm form(Map<String, String> f, String folder) {
		List<ClientForm.Contact> contacts = f.get("contact") == null ? List.of()
				: List.of(new ClientForm.Contact(f.get("contact"), f.get("designation"), f.get("contactPhone"), f.get("contactEmail"), true, null));
		return new ClientForm(f.get("name"), folder, f.get("phone"), f.get("email"), f.get("address"), f.get("city"),
				f.get("district"), f.get("state"), f.get("pin"), f.get("gstin"), f.get("elora"),
				f.get("rso"), f.get("rsoNo"), null, null, null, null, contacts, own(f));
	}

	/** One of the built-in types, from words such as "Scan centre" or "Multi speciality hospital"; null when none fits. */
	static String type(String text) {
		if (text == null) {
			return null;
		}
		String plain = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
		String word = TYPE_BY_WORD.get(plain);
		if (word == null) {
			// "Multi speciality hospital", "X-ray & scan centre", "Dental care": the telling word decides.
			word = plain.contains("dental") ? "DENTAL_CLINIC"
					: plain.matches(".*(diagnos|scan|imaging|xray|radiolog).*") ? "DIAGNOSTIC_CENTRE"
					: plain.matches(".*(hospital|clinic|nursinghome|medical|health).*") ? "HOSPITAL"
					: plain.matches(".*(lab|laborator).*") ? "LAB"
					: TYPE_BY_WORD.values().stream().filter(t -> t.toLowerCase(Locale.ROOT).replace("_", "").equals(plain))
						.findFirst().orElse(null);
		}
		return word;
	}
}
