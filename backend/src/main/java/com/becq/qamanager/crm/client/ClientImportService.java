package com.becq.qamanager.crm.client;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.function.Consumer;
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
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings clients in from Excel. Every row runs through the same {@link ClientService#create} as the form (GSTIN, PIN,
 * duplicate names and every other check), in its own transaction: a bad row never blocks or half-saves another. A dry
 * run does the same work and rolls it back, so "Ready" really means the row would be saved.
 * <p>
 * One name is one client only while the places agree: with a GSTIN on both sides the GSTIN decides, otherwise a city or a
 * state that both have and that differs makes two clients. A blank one agrees with anything. The row's place is the one it
 * would be saved with, so a missing state still comes from the PIN, the address or the GSTIN.
 * <p>
 * A row naming a client that is already registered is reported as a duplicate. The dry run also tries filling and updating
 * that client, so the page can offer each only where it would work. A row sent with {@code _mode = fill} fills only what
 * the client has empty and never changes a value it has; a value that can't be saved is left out with a note. One sent with
 * {@code _mode = update} puts the file's details over the client's and keeps whatever the file leaves blank. Both keep the
 * client's folder, unless the row also carries {@code _move = 1}.
 * <p>
 * A new row refused for a value (a wrong email), or because several clients could be meant, says {@code canAdd}: sent with
 * {@code _mode = loose} it is added without the value, with a note.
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

	/** The row key the page sets for what the user chose: "update" or "fill" a registered client, add a repeat "again", or add a row "loose", without what is wrong in it. */
	static final String MODE = "_mode";

	/** The row key the page sets when an updated client should also move to the row's folder. Without it the client stays put. */
	static final String MOVE = "_move";

	private final ClientService clients;
	private final ClientPlaces places;
	private final ClientSrf srf;
	private final QaDates dates;
	private final JdbcClient jdbc;
	private final TransactionTemplate perRow;
	private final TransactionTemplate nested;

	public ClientImportService(ClientService clients, ClientPlaces places, ClientSrf srf, QaDates dates, JdbcClient jdbc,
			PlatformTransactionManager transactions) {
		this.clients = clients;
		this.places = places;
		this.srf = srf;
		this.dates = dates;
		this.jdbc = jdbc;
		this.perRow = new TransactionTemplate(transactions);
		this.nested = new TransactionTemplate(transactions);
		this.nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
	}

	record Existing(long id, String code, String name, String type) {
	}

	/** Where a client is, in lower case; "" for what is not known. */
	record Place(String city, String state, String gstin) {

		static Place of(String city, String state, String gstin) {
			String named = state == null ? null
					: IndianStates.byName(state.strip()).map(IndianStates.State::name).orElse(state);
			return new Place(low(city), low(named), low(gstin));
		}

		static Place of(ClientForm form) {
			return of(form.city(), form.state(), form.gstin());
		}

		private static String low(String text) {
			return text == null ? "" : text.strip().toLowerCase(Locale.ROOT);
		}

		/** Whether two clients with one name can be the same client. */
		boolean fits(Place other) {
			if (!gstin.isEmpty() && !other.gstin.isEmpty()) {
				return gstin.equals(other.gstin);
			}
			return agree(city, other.city) && agree(state, other.state);
		}

		private static boolean agree(String a, String b) {
			return a.isEmpty() || b.isEmpty() || a.equals(b);
		}

		/** How many of city, state and GSTIN both have and are equal. */
		int same(Place other) {
			return (!city.isEmpty() && city.equals(other.city) ? 1 : 0) + (!state.isEmpty() && state.equals(other.state) ? 1 : 0)
					+ (!gstin.isEmpty() && gstin.equals(other.gstin) ? 1 : 0);
		}
	}

	/** A client an earlier row of the file named. */
	record Seen(String name, Place place, int row) {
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
		List<Seen> earlier = new ArrayList<>();
		List<Map<String, Object>> results = new ArrayList<>();
		int valid = 0;
		int created = 0;
		int updated = 0;
		int filled = 0;
		int duplicates = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			String mode = rows.get(i).get(MODE);
			boolean move = "1".equals(rows.get(i).get(MOVE));
			Map<String, String> row = fields(rows.get(i));
			String error = importRow(row, target, mode, move, seen, earlier, dryRun, user, result);
			if (error != null && dryRun && !result.containsKey("duplicate") && !result.containsKey("repeatOf")) {
				// On copies: nothing this tries counts for the rows after it.
				Map<String, Object> trial = new LinkedHashMap<>(result);
				if (importRow(row, target, "loose", false, new HashMap<>(seen), new ArrayList<>(earlier), true, user, trial) == null) {
					result.putAll(trial);
					result.remove("action");
					result.put("canAdd", true);
				}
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
				else if ("fill".equals(result.get("action"))) {
					filled++;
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
		summary.put("filled", dryRun ? 0 : filled);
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

	/** The row's cells by our field names ("Hospital name" → name), tidied. */
	public static Map<String, String> fields(Map<String, String> row) {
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
		splitContact(f);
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

	private static final Pattern NUMBER = Pattern.compile("\\+?\\d[\\d ().-]{5,}\\d");
	/** Words beside a number that are not a person's name. */
	private static final Pattern NUMBER_WORDS = Pattern
		.compile("(?i)\\b(or|and|mobile|mob|phone|ph|cell|tel|no|number|office|off|whatsapp|landline|fax|res|extn?)\\b");

	/**
	 * A contact cell that holds the number or email too ("Ravi 98765 43210"), or only those, is put where each part
	 * belongs. A part that has a cell of its own in the row is left as written.
	 */
	private static void splitContact(Map<String, String> f) {
		for (String key : List.of("contact", "contactPhone")) {
			String cell = f.get(key);
			if (cell == null) {
				continue;
			}
			String rest = cell;
			Matcher email = EMAIL.matcher(rest);
			String foundEmail = f.get("contactEmail") == null && email.find() ? email.group() : null;
			if (foundEmail != null) {
				rest = rest.replace(foundEmail, " ");
			}
			Matcher number = NUMBER.matcher(rest);
			String foundNumber = (key.equals("contactPhone") || f.get("contactPhone") == null) && number.find() ? number.group() : null;
			if (foundNumber != null) {
				rest = NUMBER_WORDS.matcher(NUMBER.matcher(rest).replaceAll(" ")).replaceAll(" ");
			}
			if (foundEmail == null && foundNumber == null) {
				continue;
			}
			String name = rest.replaceAll("\\([^\\p{L}]*\\)", " ").replaceAll("\\s+", " ").replaceAll("^[^\\p{L}]+|[^\\p{L}.)]+$", "").strip();
			boolean named = name.replaceAll("[^\\p{L}]", "").length() >= 3;
			if (key.equals("contactPhone")) {
				if (foundNumber == null || (named && f.get("contact") != null)) {
					continue;
				}
				if (named) {
					f.put("contact", name);
					f.put("contactPhone", foundNumber);
				}
			}
			else {
				if (named) {
					f.put("contact", name);
				}
				else {
					f.remove("contact");
				}
				if (foundNumber != null) {
					f.put("contactPhone", foundNumber);
				}
			}
			if (foundEmail != null) {
				f.put("contactEmail", foundEmail);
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

	/** The earlier row this one repeats (same name, and the places agree), or null. */
	private static Integer repeated(List<Seen> earlier, String name, Place here) {
		return earlier.stream()
			.filter(s -> s.name().equals(name) && s.place().fits(here))
			.map(Seen::row)
			.findFirst()
			.orElse(null);
	}

	private static void remember(List<Seen> earlier, String name, Place here, Map<String, Object> result) {
		earlier.add(new Seen(name, here, (Integer) result.get("row")));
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
	private String importRow(Map<String, String> f, Target target, String mode, boolean move, Map<String, Integer> seen,
			List<Seen> earlier, boolean dryRun, SessionUser user, Map<String, Object> result) {
		boolean update = "update".equals(mode);
		boolean fill = "fill".equals(mode);
		boolean again = "again".equals(mode);
		boolean loose = "loose".equals(mode);
		try {
			result.put("name", f.get("name"));
			result.put("city", f.get("city"));
			if (f.get("name") == null) {
				return "Name is missing";
			}
			String name = Checks.normName(f.get("name"));
			String folder = target.code(f);
			Place here = Place.of(target.places().fill(form(f, folder)));
			Integer first = again ? null : repeated(earlier, name, here);
			if (first != null) {
				// The page offers to add it all the same, where that would work.
				if (dryRun && folder != null && attempt(() -> tolerant(f, result, row -> add(row, folder, target, true, seen, true, user, result))) == null) {
					result.put("repeatOf", first);
				}
				boolean city = f.get("city") != null;
				return "This client" + (city ? " and city" : "") + " appear" + (city ? "" : "s") + " twice in the file";
			}
			boolean unclear = false;
			Existing existing = null;
			try {
				existing = again ? null : existing(f, here);
			}
			catch (Unclear ex) {
				if (!loose) {
					throw ex;
				}
				unclear = true;
			}
			if (existing != null) {
				remember(earlier, name, here, result);
				result.put("duplicate", true);
				result.put("existing", existing.code() + " · " + existing.name());
				result.put("clientCode", existing.code());
				// A registered client keeps its folder; it moves only when the user asked for it, row by row.
				result.put("currentFolder", target.folders().name(existing.type()));
				if (folder != null && !folder.equals(existing.type())) {
					result.put("folder", target.folders().name(folder));
				}
				String moveTo = move && folder != null ? folder : null;
				Existing found = existing;
				if (fill) {
					fill(existing, f, moveTo, target.places(), seen, dryRun, user, result);
					result.put("action", "fill");
					if (moveTo != null && !moveTo.equals(existing.type())) {
						result.put("moved", true);
					}
					return null;
				}
				if (!update) {
					if (dryRun) {
						// On copies: the SRF this tries must not look taken to the update tried after it.
						Map<String, Object> trial = new LinkedHashMap<>(result);
						if (attempt(() -> fill(found, f, null, target.places(), new HashMap<>(seen), true, user, trial)) == null) {
							result.put("fills", trial.get("fills"));
							if (trial.get("notes") != null) {
								result.put("notes", trial.get("notes"));
							}
						}
						String updateError = attempt(() -> save(found, f, null, target.places(), seen, true, user, result));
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
			if (again || loose) {
				boolean twice = again || unclear;
				tolerant(f, result, row -> add(row, folder, target, twice, seen, dryRun, user, result));
			}
			else {
				add(f, folder, target, false, seen, dryRun, user, result);
			}
			result.put("action", "create");
			// Only now: a refused row must not make a later row with the same name look like a repeat.
			remember(earlier, name, here, result);
			return null;
		}
		catch (IllegalArgumentException | ApiException ex) {
			return ex.getMessage();
		}
		catch (DataIntegrityViolationException ex) {
			return "This row conflicts with an existing record";
		}
	}

	/** Several registered clients could be the one the row means. */
	private static final class Unclear extends IllegalArgumentException {

		private Unclear(String message) {
			super(message);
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

	/** The registered client this row repeats: the same name in a place that agrees, the one with most in common first. */
	private Existing existing(Map<String, String> f, Place here) {
		record Found(Existing client, int same) {
		}
		List<Found> found = new ArrayList<>();
		jdbc.sql("""
				SELECT id, client_code, name, type, city, state, gstin
				FROM client
				WHERE name_norm = :name
				ORDER BY active DESC, id""")
			.param("name", Checks.normName(f.get("name")))
			.query(rs -> {
				Place place = Place.of(rs.getString("city"), rs.getString("state"), rs.getString("gstin"));
				if (place.fits(here)) {
					found.add(new Found(new Existing(rs.getLong("id"), rs.getString("client_code"), rs.getString("name"),
							rs.getString("type")), place.same(here)));
				}
			});
		int most = found.stream().mapToInt(Found::same).max().orElse(0);
		List<Existing> best = found.stream().filter(c -> c.same() == most).map(Found::client).toList();
		if (best.size() > 1 && here.city().isEmpty() && here.gstin().isEmpty()) {
			throw new Unclear("More than one client is called \"" + f.get("name") + "\". Add the City to tell which one");
		}
		return best.isEmpty() ? null : best.getFirst();
	}

	/** The city and state the row is saved with, for the page to show before importing. */
	private static void place(ClientForm form, Map<String, Object> result) {
		result.put("city", Checks.blankToNull(form.city()));
		result.put("state", Checks.blankToNull(form.state()));
	}

	/** Updates a registered client with the file's details, keeping what the file leaves blank, and its folder unless moveTo. */
	private void save(Existing existing, Map<String, String> f, String moveTo, ClientPlaces.Finder places,
			Map<String, Integer> seen, boolean dryRun, SessionUser user, Map<String, Object> result) {
		tolerant(f, result, row -> perRow.executeWithoutResult(status -> {
			Map<String, Object> now = clients.get(existing.id(), user);
			ClientForm form = places.fill(merged(now, row, moveTo));
			place(form, result);
			clients.update(existing.id(), form, user);
			giveSrf(existing.id(), row, false, seen, result);
			if (dryRun) {
				status.setRollbackOnly();
			}
		}));
	}

	/** A field the client's checks name: the sheet's key for it and what the page calls it. */
	private record SheetField(String key, String label) {
	}

	private static final Map<String, SheetField> SHEET_FIELD = Map.ofEntries(Map.entry("phone", new SheetField("phone", "Phone")),
			Map.entry("email", new SheetField("email", "Email")), Map.entry("address", new SheetField("address", "Address")),
			Map.entry("city", new SheetField("city", "City")), Map.entry("district", new SheetField("district", "District")),
			Map.entry("state", new SheetField("state", "State")), Map.entry("pin", new SheetField("pin", "PIN")),
			Map.entry("gstin", new SheetField("gstin", "GSTIN")), Map.entry("eloraInstituteId", new SheetField("elora", "eLORA ID")),
			Map.entry("rsoName", new SheetField("rso", "RSO name")), Map.entry("rsoApprovalNo", new SheetField("rsoNo", "RSO approval no.")),
			Map.entry("contacts", new SheetField("contact", "Contact")), Map.entry("srf", new SheetField("srf", "SRF no.")));

	/** The most values one row can have left out before it is refused. */
	private static final int MAX_LEFT_OUT = 15;

	/**
	 * An administrator said an import row is this registered client (an approved "same client" card): fills what the
	 * client has empty from the row; nothing it has changes, nor its Type.
	 *
	 * @return what was filled ({@code fills}) and any value left out ({@code notes})
	 */
	public Map<String, Object> fillInto(long clientId, Map<String, String> raw, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		Existing existing = jdbc.sql("SELECT id, client_code, name, type FROM client WHERE id = :id")
			.param("id", clientId)
			.query((rs, n) -> new Existing(rs.getLong("id"), rs.getString("client_code"), rs.getString("name"), rs.getString("type")))
			.optional()
			.orElseThrow(() -> ApiException.invalid("id", "This client was deleted"));
		Map<String, Object> result = new LinkedHashMap<>();
		fill(existing, fields(raw), null, places.open(), new HashMap<>(), false, user, result);
		return result;
	}

	/**
	 * Fills what the registered client has empty from the file; a value it has never changes. A value of the file that the
	 * client's checks refuse is left out with a note, and the rest is still filled.
	 */
	private void fill(Existing existing, Map<String, String> f, String moveTo, ClientPlaces.Finder places,
			Map<String, Integer> seen, boolean dryRun, SessionUser user, Map<String, Object> result) {
		tolerant(f, result, row -> fillOnce(existing, row, moveTo, places, seen, dryRun, user, result));
	}

	/**
	 * Runs the work on the row. A value the client's checks refuse is left out with a note and the work is tried again; a
	 * refusal that is not about a value of the file stays a refusal.
	 */
	private static void tolerant(Map<String, String> f, Map<String, Object> result, Consumer<Map<String, String>> work) {
		Map<String, String> row = new LinkedHashMap<>(f);
		List<String> notes = new ArrayList<>();
		while (true) {
			try {
				work.accept(row);
				break;
			}
			catch (ApiException | IllegalArgumentException ex) {
				SheetField field = refused(ex);
				String value = field == null ? null : row.remove(field.key());
				if (value == null || notes.size() == MAX_LEFT_OUT) {
					throw ex;
				}
				if (field.key().equals("contact")) {
					row.keySet().removeAll(List.of("designation", "contactPhone", "contactEmail"));
				}
				notes.add(field.label() + " \"" + value + "\" not filled: " + ex.getMessage());
			}
		}
		if (!notes.isEmpty()) {
			result.put("notes", notes);
		}
	}

	/** The sheet's field a refusal is about, or null. Of a contact only the wrong part goes, not the person. */
	private static SheetField refused(RuntimeException ex) {
		String message = ex.getMessage();
		if (!(ex instanceof ApiException api)) {
			return message != null && message.startsWith("SRF ") ? SHEET_FIELD.get("srf") : null;
		}
		if ("contacts".equals(api.field())) {
			if (message.startsWith("Email")) {
				return new SheetField("contactEmail", "Contact email");
			}
			if (message.startsWith("Contact phone")) {
				return new SheetField("contactPhone", "Contact phone");
			}
			if (message.startsWith("Designation")) {
				return new SheetField("designation", "Designation");
			}
		}
		return api.field() == null ? null : SHEET_FIELD.get(api.field());
	}

	private void fillOnce(Existing existing, Map<String, String> row, String moveTo, ClientPlaces.Finder places,
			Map<String, Integer> seen, boolean dryRun, SessionUser user, Map<String, Object> result) {
		perRow.executeWithoutResult(status -> {
			Map<String, Object> now = clients.get(existing.id(), user);
			ClientForm form = places.fill(gaps(now, row, moveTo));
			place(form, result);
			List<String> filled = filled(now, form);
			// Nothing to fill is not an edit.
			if (!filled.isEmpty() || (moveTo != null && !moveTo.equals(existing.type()))) {
				clients.update(existing.id(), form, user);
			}
			giveSrf(existing.id(), row, false, seen, result);
			if (result.get("srf") != null && blank(now.get("srfNo"))) {
				filled.add("SRF");
			}
			result.put("fills", filled);
			if (dryRun) {
				status.setRollbackOnly();
			}
		});
	}

	/**
	 * For another sheet's import that names the client (the ULR register), inside its transaction: fills what the client
	 * has empty from the row. A value the client's checks refuse is left out with a note; it never stops the row itself.
	 * A row of another city is another branch, so nothing of it is filled in.
	 */
	public void fillDetails(long clientId, Map<String, String> f, SessionUser user, Map<String, Object> result) {
		Object city = clients.get(clientId, user).get("city");
		if (!blank(city) && f.get("city") != null && !city.toString().strip().equalsIgnoreCase(f.get("city"))) {
			return;
		}
		try {
			// A savepoint: a refused update is undone without losing the rest of the row.
			tolerant(f, result, row -> nested.executeWithoutResult(status -> {
				Map<String, Object> now = clients.get(clientId, user);
				ClientForm form = gaps(now, row, null);
				List<String> filled = filled(now, form);
				if (!filled.isEmpty()) {
					clients.update(clientId, form, user);
					result.put("fills", filled);
				}
			}));
		}
		catch (ApiException | IllegalArgumentException ex) {
			result.put("notes", new ArrayList<>(List.of("Client details not filled: " + ex.getMessage())));
		}
	}

	/** The stored details, with the file's only where the client has none. The folder stays as in {@link #merged}. */
	@SuppressWarnings("unchecked")
	static ClientForm gaps(Map<String, Object> now, Map<String, String> f, String moveTo) {
		List<ClientForm.Contact> contacts = new ArrayList<>();
		String wanted = f.get("contact") == null ? null : Checks.normName(f.get("contact"));
		boolean known = false;
		for (Map<String, Object> c : (List<Map<String, Object>>) now.getOrDefault("contacts", List.of())) {
			boolean same = !known && Checks.normName(text(c.get("name"))).equals(wanted);
			known |= same;
			contacts.add(new ClientForm.Contact(text(c.get("name")), gap(c.get("designation"), same ? f.get("designation") : null),
					gap(c.get("phone"), same ? f.get("contactPhone") : null), gap(c.get("email"), same ? f.get("contactEmail") : null),
					Boolean.TRUE.equals(c.get("isPrimary")), ((Number) c.get("id")).longValue()));
		}
		if (wanted != null && !known) {
			contacts.add(new ClientForm.Contact(f.get("contact"), f.get("designation"), f.get("contactPhone"), f.get("contactEmail"),
					contacts.isEmpty(), null));
		}
		Map<String, String> extra = own(f);
		extra.keySet().removeIf(label -> hasExtra(now, label));
		return new ClientForm(text(now.get("name")), moveTo != null ? moveTo : text(now.get("type")),
				gap(now.get("phone"), f.get("phone")), gap(now.get("email"), f.get("email")), gap(now.get("address"), f.get("address")),
				gap(now.get("city"), f.get("city")), gap(now.get("district"), f.get("district")), gap(now.get("state"), f.get("state")),
				gap(now.get("pin"), f.get("pin")), gap(now.get("gstin"), f.get("gstin")),
				gap(now.get("eloraInstituteId"), f.get("elora")), gap(now.get("rsoName"), f.get("rso")),
				gap(now.get("rsoApprovalNo"), f.get("rsoNo")), text(now.get("nabhStatus")), text(now.get("nabhNo")),
				date(now.get("nabhValidUntil")), date(now.get("nabhNextAssessment")), contacts, extra);
	}

	private static String gap(Object stored, String fromFile) {
		return blank(stored) && fromFile != null ? fromFile : text(stored);
	}

	private static boolean blank(Object value) {
		return value == null || value.toString().isBlank();
	}

	/** Whether the client has a value in this column of the office's own. */
	@SuppressWarnings("unchecked")
	private static boolean hasExtra(Map<String, Object> now, String label) {
		return ((Map<String, Object>) now.getOrDefault("extra", Map.of())).entrySet().stream()
			.anyMatch(e -> e.getKey().strip().equalsIgnoreCase(label.strip()) && !blank(e.getValue()));
	}

	/** What the form has that the client did not, by the names the page shows. */
	@SuppressWarnings("unchecked")
	private static List<String> filled(Map<String, Object> now, ClientForm form) {
		List<String> filled = new ArrayList<>();
		note(filled, "Phone", now.get("phone"), form.phone());
		note(filled, "Email", now.get("email"), form.email());
		note(filled, "Address", now.get("address"), form.address());
		note(filled, "City", now.get("city"), form.city());
		note(filled, "District", now.get("district"), form.district());
		note(filled, "State", now.get("state"), form.state());
		note(filled, "PIN", now.get("pin"), form.pin());
		note(filled, "GSTIN", now.get("gstin"), form.gstin());
		note(filled, "eLORA ID", now.get("eloraInstituteId"), form.eloraInstituteId());
		note(filled, "RSO name", now.get("rsoName"), form.rsoName());
		note(filled, "RSO approval no.", now.get("rsoApprovalNo"), form.rsoApprovalNo());
		Map<Long, Map<String, Object>> stored = new HashMap<>();
		((List<Map<String, Object>>) now.getOrDefault("contacts", List.of())).forEach(c -> stored.put(((Number) c.get("id")).longValue(), c));
		for (ClientForm.Contact contact : form.contacts()) {
			if (contact.id() == null) {
				filled.add("Contact " + contact.name());
				continue;
			}
			Map<String, Object> old = stored.get(contact.id());
			note(filled, "Designation", old.get("designation"), contact.designation());
			note(filled, "Contact phone", old.get("phone"), contact.phone());
			note(filled, "Contact email", old.get("email"), contact.email());
		}
		filled.addAll(form.extra().keySet());
		return filled;
	}

	private static void note(List<String> filled, String label, Object before, String after) {
		if (blank(before) && !blank(after)) {
			filled.add(label);
		}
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
