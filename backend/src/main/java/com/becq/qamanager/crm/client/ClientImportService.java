package com.becq.qamanager.crm.client;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings clients in from Excel. Every row runs through the same {@link ClientService#create} as the form (GSTIN, PIN,
 * duplicate names and every other check), in its own transaction: a bad row never blocks or half-saves another. A dry
 * run does the same work and rolls it back, so "Ready" really means the row would be saved.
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
			Map.entry("rso", "rso"), Map.entry("rsoname", "rso"), Map.entry("rsoapprovalno", "rsoNo"),
			Map.entry("contact", "contact"), Map.entry("contactperson", "contact"), Map.entry("designation", "designation"),
			Map.entry("contactphone", "contactPhone"), Map.entry("contactmobile", "contactPhone"),
			Map.entry("conpermobileno", "contactPhone"), Map.entry("contactemail", "contactEmail"),
			Map.entry("contactmail", "contactEmail"), Map.entry("conpermailid", "contactEmail"));

	private static final Map<String, String> TYPE_BY_WORD = Map.of("hospital", "HOSPITAL", "diagnosticcentre", "DIAGNOSTIC_CENTRE",
			"diagnosticcenter", "DIAGNOSTIC_CENTRE", "scancentre", "DIAGNOSTIC_CENTRE", "dentalclinic", "DENTAL_CLINIC",
			"dental", "DENTAL_CLINIC", "lab", "LAB", "laboratory", "LAB", "other", "OTHER");

	private final ClientService clients;
	private final TransactionTemplate perRow;

	public ClientImportService(ClientService clients, PlatformTransactionManager transactions) {
		this.clients = clients;
		this.perRow = new TransactionTemplate(transactions);
	}

	public Map<String, Object> importRows(List<Map<String, String>> rows, boolean dryRun, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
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
			String error = importRow(fields(rows.get(i)), seen, dryRun, user, result);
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

	static Map<String, String> fields(Map<String, String> row) {
		Map<String, String> result = new LinkedHashMap<>();
		row.forEach((header, value) -> {
			String field = header == null ? null
					: FIELD_BY_HEADER.get(header.toLowerCase(Locale.ROOT).replaceAll("[\\s._()/-]", ""));
			if (field != null && value != null && !value.isBlank()) {
				result.putIfAbsent(field, value.strip());
			}
		});
		return result;
	}

	/** Returns the reason the row is refused, or null when it is fine. */
	private String importRow(Map<String, String> f, Set<String> seen, boolean dryRun, SessionUser user,
			Map<String, Object> result) {
		try {
			result.put("name", f.get("name"));
			result.put("city", f.get("city"));
			if (f.get("name") == null) {
				return "Name is missing";
			}
			String key = Checks.normName(f.get("name")) + "|" + String.valueOf(f.get("city")).toLowerCase(Locale.ROOT).strip();
			if (seen.contains(key)) {
				return "This client and city appear twice in the file";
			}
			ClientForm form = form(f);
			perRow.executeWithoutResult(status -> {
				Map<String, Object> saved = clients.create(form, user);
				result.put("clientCode", saved.get("clientCode"));
				if (dryRun) {
					status.setRollbackOnly();
					result.remove("clientCode");
				}
			});
			// Only now: a refused row must not make a later row with the same name look like a repeat.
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

	private static ClientForm form(Map<String, String> f) {
		List<ClientForm.Contact> contacts = f.get("contact") == null ? List.of()
				: List.of(new ClientForm.Contact(f.get("contact"), f.get("designation"), f.get("contactPhone"), f.get("contactEmail"), true, null));
		return new ClientForm(f.get("name"), type(f.get("type")), f.get("phone"), f.get("email"), f.get("address"), f.get("city"),
				f.get("district"), f.get("state"), f.get("pin"), f.get("gstin"), f.get("elora"),
				f.get("rso"), f.get("rsoNo"), null, null, null, null, contacts);
	}

	/** A type in words or as the code; blank is a hospital. */
	private static String type(String text) {
		if (text == null) {
			return "HOSPITAL";
		}
		String word = TYPE_BY_WORD.get(text.toLowerCase(Locale.ROOT).replaceAll("[\\s_-]", ""));
		if (word == null) {
			throw new IllegalArgumentException("\"" + text + "\" is not a client type (Hospital, Diagnostic centre, Dental clinic, Lab, Other)");
		}
		return word;
	}
}
