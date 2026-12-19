package com.becq.qamanager.vault;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.NumberSeriesService;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Brings eLORA logins in from Excel: the fields of the Add credential form. Every row runs through the same
 * {@link CredentialService} as the form, in its own transaction; a dry run does the same work and rolls it back. No
 * password is ever in an answer or a message. Callers check that the vault is open.
 * <p>
 * A row only finds a client and a machine that are registered, never adds one, and is refused when it could mean more
 * than one: a password must not land on another hospital. A login already saved (same client, machine and username) is a
 * duplicate; with {@code _mode = update} it takes the file's password.
 */
@Service
public class CredentialImportService {

	private static final int MAX_ROWS = 2000;

	private final CredentialService credentials;
	private final VaultAccessService access;
	private final JdbcClient jdbc;
	private final TransactionTemplate perRow;

	public CredentialImportService(CredentialService credentials, VaultAccessService access, JdbcClient jdbc,
			PlatformTransactionManager transactions) {
		this.credentials = credentials;
		this.access = access;
		this.jdbc = jdbc;
		this.perRow = new TransactionTemplate(transactions);
	}

	private record Found(long id, String name) {
	}

	public Map<String, Object> importRows(SessionUser user, List<Map<String, String>> rows, boolean dryRun, ClientInfo from) {
		access.requireAdmin(user);
		if (rows == null || rows.isEmpty() || rows.stream().anyMatch(Objects::isNull)) {
			throw refuse("There are no rows to import");
		}
		if (rows.size() > MAX_ROWS) {
			throw refuse("Import at most " + MAX_ROWS + " rows at a time");
		}
		Set<String> seen = new HashSet<>();
		List<Map<String, Object>> results = new ArrayList<>();
		int created = 0;
		int updated = 0;
		int duplicates = 0;
		for (int i = 0; i < rows.size(); i++) {
			Map<String, Object> result = new LinkedHashMap<>();
			result.put("row", i + 1);
			try {
				importRow(user, rows.get(i), seen, dryRun, from, result);
				result.put("ok", true);
				if ("update".equals(result.get("action"))) {
					updated++;
				}
				else {
					created++;
				}
			}
			catch (VaultException ex) {
				result.put("ok", false);
				result.put("error", ex.getMessage());
			}
			if (Boolean.TRUE.equals(result.get("duplicate"))) {
				duplicates++;
			}
			results.add(result);
		}
		Map<String, Object> summary = new LinkedHashMap<>();
		summary.put("rows", results);
		summary.put("valid", created + updated);
		summary.put("invalid", rows.size() - created - updated);
		summary.put("duplicates", duplicates);
		summary.put("imported", dryRun ? 0 : created);
		summary.put("updated", dryRun ? 0 : updated);
		return summary;
	}

	private void importRow(SessionUser user, Map<String, String> row, Set<String> seen, boolean dryRun, ClientInfo from,
			Map<String, Object> result) {
		String username = text(row, "username");
		String password = row.get("password");
		result.put("name", text(row, "client"));
		result.put("serialNo", text(row, "serial"));
		result.put("username", username);
		Found client = client(row);
		result.put("name", client.name());
		Found machine = machine(client, row);
		Long machineId = machine == null ? null : machine.id();
		result.put("serialNo", machine == null ? null : machine.name());
		if (username == null) {
			throw refuse("Username is missing");
		}
		if (password == null || password.isBlank()) {
			throw refuse("Password is missing");
		}
		String key = client.id() + "|" + machineId + "|" + username.toLowerCase(Locale.ROOT);
		if (seen.contains(key)) {
			throw refuse("This login appears twice in the file");
		}
		Long saved = saved(client.id(), machineId, username);
		if (saved != null) {
			seen.add(key);
			result.put("duplicate", true);
			result.put("existing", client.name() + " \u00b7 " + username);
			if (!"update".equals(row.get("_mode"))) {
				throw refuse("This login is already saved");
			}
			result.put("action", "update");
			run(dryRun, () -> credentials.updatePassword(user, saved, password, from));
			return;
		}
		run(dryRun, () -> credentials.create(user, new CredentialForm(client.id(), machineId, username, password), from));
		result.put("action", "create");
		// Only now: a refused row must not make a later one look like a repeat.
		seen.add(key);
	}

	private void run(boolean dryRun, Runnable work) {
		perRow.executeWithoutResult(status -> {
			work.run();
			if (dryRun) {
				status.setRollbackOnly();
			}
		});
	}

	/** The client by its eLORA institute ID, else by its code or name. A name that does not go with the ID is refused. */
	private Found client(Map<String, String> row) {
		String name = text(row, "client");
		String elora = text(row, "elora");
		if (name == null && elora == null) {
			throw refuse("Client is missing");
		}
		List<Found> byName = name == null ? List.of() : clients("upper(client_code) = upper(:code) OR name_norm = :norm", name);
		List<Found> byId = elora == null ? List.of() : clients("lower(elora_institute_id) = lower(:text)", elora);
		List<Found> found = byId.isEmpty() ? byName : name == null ? byId : byId.stream().filter(byName::contains).toList();
		if (found.isEmpty() && !byId.isEmpty()) {
			throw refuse("eLORA ID " + elora + " belongs to " + byId.getFirst().name() + ", not to the client in the file");
		}
		if (found.isEmpty()) {
			throw refuse("No client is registered as \"" + (name == null ? elora : name) + "\". Add the client first");
		}
		if (found.size() > 1) {
			throw refuse("More than one client is called \"" + (name == null ? elora : name) + "\". Put the Client ID (001) in the Client column");
		}
		return found.getFirst();
	}

	private List<Found> clients(String where, String text) {
		return jdbc.sql("SELECT id, name FROM client WHERE " + where + " ORDER BY id")
			.param("text", text)
			.param("code", NumberSeriesService.clientId(text))
			.param("norm", Checks.normName(text))
			.query((rs, n) -> new Found(rs.getLong("id"), rs.getString("name")))
			.list();
	}

	/** The client's machine by its serial number, AERB ID or licence number; null when the row names none (a client login). */
	private Found machine(Found client, Map<String, String> row) {
		String serial = text(row, "serial");
		String aerb = text(row, "aerb");
		String licence = text(row, "licence");
		if (serial == null && aerb == null && licence == null) {
			return null;
		}
		List<Found> found = jdbc.sql("""
				SELECT id, serial_no
				FROM equipment
				WHERE client_id = :client AND (:serial = '' OR serial_norm = :serial)
				  AND (:aerb = '' OR :serial <> '' OR lower(aerb_equipment_id) = lower(:aerb))
				  AND (:licence = '' OR :serial <> '' OR :aerb <> '' OR lower(licence_reg_no) = lower(:licence))
				ORDER BY id""")
			.param("client", client.id())
			.param("serial", serial == null ? "" : Checks.normSerial(serial))
			.param("aerb", aerb == null ? "" : aerb)
			.param("licence", licence == null ? "" : licence)
			.query((rs, n) -> new Found(rs.getLong("id"), rs.getString("serial_no")))
			.list();
		String wanted = serial != null ? serial : aerb != null ? aerb : licence;
		if (found.isEmpty()) {
			throw refuse(client.name() + " has no machine \"" + wanted + "\". Add the machine first, or leave it blank for a client login");
		}
		if (found.size() > 1) {
			throw refuse(client.name() + " has more than one machine \"" + wanted + "\". Add this login with Add credential");
		}
		return found.getFirst();
	}

	private Long saved(long clientId, Long machineId, String username) {
		return jdbc.sql("""
				SELECT id FROM vault_credential
				WHERE client_id = :client AND equipment_id IS NOT DISTINCT FROM CAST(:machine AS bigint)
				  AND lower(username) = lower(:username)
				ORDER BY id LIMIT 1""")
			.param("client", clientId)
			.param("machine", machineId, java.sql.Types.BIGINT)
			.param("username", username)
			.query(Long.class)
			.optional()
			.orElse(null);
	}

	private static String text(Map<String, String> row, String key) {
		String value = row.get(key);
		return value == null || value.isBlank() ? null : value.replaceAll("\\s+", " ").strip();
	}

	private static VaultException refuse(String message) {
		return new VaultException(HttpStatus.BAD_REQUEST, message, null);
	}
}
