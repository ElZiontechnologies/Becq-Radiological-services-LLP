package com.becq.qamanager.crm.approval;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientCategories;
import com.becq.qamanager.crm.client.ClientImportService;
import com.becq.qamanager.crm.client.ClientMatcher;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * A client import no longer saves straight away. Check runs as before; Import then puts every ready row in the approval
 * inbox, and the row is saved only when an administrator approves it:
 * <ul>
 * <li>NEW_CLIENT: a row that would add a client. The card shows the registered clients it may be (same eLORA, GSTIN, or a
 * name alike in the same place) and the Type its name suggests. Add it (in that Type or another), say it is one of
 * those clients (only their empty details are filled), or leave it out.</li>
 * <li>DUPLICATE: a row the user chose to fill or update a registered client with. Approve or leave out.</li>
 * </ul>
 * An approved row runs through the same import as before, alone, so every check of the import still applies.
 */
@Service
public class ImportApprovals {

	private final ClientImportService imports;
	private final ClientMatcher matcher;
	private final ClientCategories categories;
	private final ClientService clients;
	private final ApprovalStore store;
	private final JdbcClient jdbc;

	public ImportApprovals(ClientImportService imports, ClientMatcher matcher, ClientCategories categories, ClientService clients,
			ApprovalStore store, JdbcClient jdbc) {
		this.imports = imports;
		this.matcher = matcher;
		this.categories = categories;
		this.clients = clients;
		this.store = store;
		this.jdbc = jdbc;
	}

	/**
	 * Checks the rows as the import always has, then opens a card for each ready one. Nothing is saved.
	 *
	 * @param source what the page calls the file, shown on the cards
	 * @return the check's summary, with {@code queued} (cards opened) and each queued row marked {@code queued}
	 */
	@SuppressWarnings("unchecked")
	public Map<String, Object> queue(List<Map<String, String>> rows, String folder, boolean sheetType, String source,
			SessionUser user) {
		Map<String, Object> summary = imports.importRows(rows, true, folder, sheetType, user);
		String batch = UUID.randomUUID().toString().substring(0, 8);
		String from = source == null || source.isBlank() ? "Import" : "Import " + source;
		List<ClientCategories.Rule> rules = categories.rules();
		int queued = 0;
		for (Map<String, Object> r : (List<Map<String, Object>>) summary.get("rows")) {
			if (!Boolean.TRUE.equals(r.get("ok"))) {
				continue;
			}
			int at = (Integer) r.get("row");
			Map<String, String> raw = rows.get(at - 1);
			Map<String, Object> payload = new LinkedHashMap<>();
			payload.put("row", raw);
			payload.put("folder", folder);
			payload.put("sheetType", sheetType);
			payload.put("check", r);
			String subject = "import:" + batch + ":" + at;
			String action = (String) r.get("action");
			if ("update".equals(action) || "fill".equals(action)) {
				store.ask("DUPLICATE", subject, "DUPLICATE:" + batch + ":" + action, payload,
						List.of("Already registered as " + r.get("existing")), from + ", row " + at, user);
			}
			else {
				Map<String, String> f = ClientImportService.fields(raw);
				List<Map<String, Object>> may = matcher.find(new ClientMatcher.Entry(f.get("name"), f.get("city"), f.get("district"),
						f.get("pin"), f.get("gstin"), f.get("elora")), 0);
				payload.put("matches", may);
				ClientCategories.Suggestion s = ClientCategories.suggest(f.get("name"), rules);
				if (s != null) {
					Map<String, Object> suggestion = new LinkedHashMap<>();
					suggestion.put("category", s.category());
					suggestion.put("folderCode", s.folderCode());
					suggestion.put("folderName", s.folderName());
					suggestion.put("word", s.word());
					payload.put("suggestion", suggestion);
				}
				List<String> reasons = new ArrayList<>();
				may.forEach(m -> reasons.add("May be " + m.get("name") + " (Client ID " + m.get("clientCode") + ")"));
				// A row that may be a registered client is decided on its own; the others can be added all together.
				store.ask("NEW_CLIENT", subject, may.isEmpty() ? "NEW_CLIENT:" + batch : null, payload, reasons, from + ", row " + at,
						user);
			}
			r.put("queued", true);
			queued++;
		}
		summary.put("queued", queued);
		summary.put("imported", 0);
		summary.put("updated", 0);
		summary.put("filled", 0);
		return summary;
	}

	/**
	 * NEW_CLIENT: ADD (choice: another Type than the row's), SAME (choice: the registered client's id). DUPLICATE: APPROVE.
	 *
	 * @return what was done, kept for Undo
	 */
	@SuppressWarnings("unchecked")
	Map<String, Object> apply(String kind, Map<String, Object> payload, String decision, String choice, SessionUser user) {
		Map<String, String> row = new LinkedHashMap<>((Map<String, String>) payload.get("row"));
		String folder = (String) payload.get("folder");
		boolean sheetType = Boolean.TRUE.equals(payload.get("sheetType"));
		Map<String, Object> result = new LinkedHashMap<>();
		if ("NEW_CLIENT".equals(kind) && "SAME".equals(decision)) {
			long id;
			try {
				id = Long.parseLong(choice);
			}
			catch (NumberFormatException | NullPointerException ex) {
				throw ApiException.invalid("choice", "Choose which registered client it is");
			}
			Map<String, Object> filled = imports.fillInto(id, row, user);
			result.put("clientId", id);
			result.put("same", true);
			result.put("fills", filled.get("fills"));
			return result;
		}
		boolean add = "NEW_CLIENT".equals(kind) && "ADD".equals(decision);
		if (!add && !("DUPLICATE".equals(kind) && "APPROVE".equals(decision))) {
			throw ApiException.invalid("decision", "Choose what to do with this row");
		}
		if (add && choice != null && !choice.isBlank()) {
			folder = choice;
			sheetType = false;
		}
		Map<String, Object> done = imports.importRows(List.of(row), false, folder, sheetType, user);
		Map<String, Object> r = ((List<Map<String, Object>>) done.get("rows")).getFirst();
		if (!Boolean.TRUE.equals(r.get("ok"))) {
			throw ApiException.invalid("row", "Not saved: " + r.get("error"));
		}
		String code = (String) r.get("clientCode");
		result.put("clientCode", code);
		result.put("action", r.get("action"));
		if (code != null) {
			jdbc.sql("SELECT id FROM client WHERE client_code = :code ORDER BY id DESC LIMIT 1").param("code", code)
				.query(Long.class).optional().ifPresent(id -> result.put("clientId", id));
		}
		return result;
	}

	/** Only a client this approval added can be taken back (if nothing was added to it since); a fill or update can't. */
	void undo(String kind, Map<String, Object> result, SessionUser user) {
		if (!"NEW_CLIENT".equals(kind) || Boolean.TRUE.equals(result.get("same")) || result.get("clientId") == null) {
			throw ApiException.invalid("id", "Details filled into a registered client can't be undone here: change them on the client");
		}
		long id = ((Number) result.get("clientId")).longValue();
		String name = jdbc.sql("SELECT name FROM client WHERE id = :id").param("id", id).query(String.class).optional()
			.orElseThrow(() -> ApiException.invalid("id", "This client was deleted already"));
		clients.delete(id, name, user);
	}
}
