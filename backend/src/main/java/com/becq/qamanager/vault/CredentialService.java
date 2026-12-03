package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.sql.Types;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.Paged;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The portal logins of clients and their machines. Client and machine details, including the registration IDs,
 * are only read from the CRM tables. Nothing here returns a password. Callers check that the vault is open.
 */
@Service
public class CredentialService {

	private static final Set<String> PORTALS = Set.of("AERB_ELORA", "EMAIL", "PACS_RIS", "HIS", "VENDOR", "OTHER");

	public enum Use {
		SHOW, COPY
	}

	public record ClientRow(long id, String code, String name, String city, long logins) {
	}

	public record Client(long id, String code, String name, String city, String eloraInstituteId) {
	}

	public record Machine(long id, String modality, String make, String model, String serialNo,
			String aerbEquipmentId, String licenceRegNo) {
	}

	public record Credential(long id, Long equipmentId, String portal, String loginUrl, String username, String notes,
			OffsetDateTime passwordChangedAt) {
	}

	/** A saved login with the client and machine it belongs to, as one table row. */
	public record LoginRow(long id, long clientId, String clientName, String eloraInstituteId, Long equipmentId,
			String modality, String make, String model, String serialNo, String aerbEquipmentId, String licenceRegNo,
			String portal, String loginUrl, String username, String notes) {
	}

	public record ClientVault(Client client, List<Machine> machines, List<Credential> credentials) {
	}

	private record Owner(long clientId, Long equipmentId) {
	}

	private final JdbcClient jdbc;
	private final VaultCrypto crypto;
	private final VaultAccessService access;
	private final VaultAudit audit;

	public CredentialService(JdbcClient jdbc, VaultCrypto crypto, VaultAccessService access, VaultAudit audit) {
		this.jdbc = jdbc;
		this.crypto = crypto;
		this.access = access;
		this.audit = audit;
	}

	/** Finds clients by name or code, eLORA institute ID, or a machine's serial number or registration ID. */
	public Paged<ClientRow> search(String query, int page) {
		String text = query == null ? "" : query.strip();
		String like = containing(text);
		String where = """
				FROM client c
				WHERE (:all OR c.name ILIKE :like OR c.client_code ILIKE :like OR c.elora_institute_id ILIKE :like
				   OR EXISTS (SELECT 1 FROM equipment e WHERE e.client_id = c.id
				              AND (e.serial_no ILIKE :like OR e.aerb_equipment_id ILIKE :like OR e.licence_reg_no ILIKE :like)))
				""";
		long total = jdbc.sql("SELECT count(*) " + where)
			.param("all", text.isEmpty())
			.param("like", like)
			.query(Long.class)
			.single();
		int shown = Paged.clamp(page, total);
		List<ClientRow> rows = jdbc.sql("""
				SELECT c.id, c.client_code, c.name, c.city,
				       (SELECT count(*) FROM vault_credential v WHERE v.client_id = c.id) AS logins
				""" + where + "ORDER BY c.name, c.id LIMIT :size OFFSET :offset")
			.param("all", text.isEmpty())
			.param("like", like)
			.param("size", Paged.SIZE)
			.param("offset", (shown - 1) * Paged.SIZE)
			.query((rs, n) -> new ClientRow(rs.getLong("id"), rs.getString("client_code"), rs.getString("name"),
					rs.getString("city"), rs.getLong("logins")))
			.list();
		return new Paged<>(rows, total, shown, Paged.SIZE);
	}

	/** Every saved login, searchable like the client list and by username. */
	public Paged<LoginRow> logins(String query, int page) {
		String text = query == null ? "" : query.strip();
		String from = """
				FROM vault_credential v
				JOIN client c ON c.id = v.client_id
				LEFT JOIN equipment e ON e.id = v.equipment_id
				WHERE (:all OR c.name ILIKE :like OR c.client_code ILIKE :like OR c.elora_institute_id ILIKE :like
				   OR v.username ILIKE :like OR e.serial_no ILIKE :like OR e.aerb_equipment_id ILIKE :like
				   OR e.licence_reg_no ILIKE :like)
				""";
		long total = jdbc.sql("SELECT count(*) " + from)
			.param("all", text.isEmpty())
			.param("like", containing(text))
			.query(Long.class)
			.single();
		int shown = Paged.clamp(page, total);
		List<LoginRow> rows = jdbc.sql("""
				SELECT v.id, v.client_id, c.name, c.elora_institute_id, v.equipment_id, e.modality, e.make, e.model,
				       e.serial_no, e.aerb_equipment_id, e.licence_reg_no, v.portal, v.login_url, v.username, v.notes
				""" + from + "ORDER BY c.name, e.serial_no NULLS FIRST, v.portal, v.id LIMIT :size OFFSET :offset")
			.param("all", text.isEmpty())
			.param("like", containing(text))
			.param("size", Paged.SIZE)
			.param("offset", (shown - 1) * Paged.SIZE)
			.query((rs, n) -> new LoginRow(rs.getLong("id"), rs.getLong("client_id"), rs.getString("name"),
					rs.getString("elora_institute_id"), rs.getObject("equipment_id", Long.class),
					rs.getString("modality"), rs.getString("make"), rs.getString("model"), rs.getString("serial_no"),
					rs.getString("aerb_equipment_id"), rs.getString("licence_reg_no"), rs.getString("portal"),
					rs.getString("login_url"), rs.getString("username"), rs.getString("notes")))
			.list();
		return new Paged<>(rows, total, shown, Paged.SIZE);
	}

	/** The password itself, for Show or Copy. Each time is recorded before it is handed out. */
	@Transactional
	public String reveal(SessionUser user, long id, Use use, ClientInfo from) {
		Owner owner = owner(id);
		byte[] sealed = jdbc.sql("SELECT password_enc FROM vault_credential WHERE id = :id")
			.param("id", id)
			.query(byte[].class)
			.single();
		String password = new String(crypto.decrypt(sealed, purpose(id)), StandardCharsets.UTF_8);
		audit.record(user, use == Use.COPY ? "PASSWORD_COPIED" : "PASSWORD_SHOWN", from, id, owner.clientId(),
				owner.equipmentId(), null);
		return password;
	}

	public ClientVault client(long clientId) {
		Client client = jdbc.sql("SELECT id, client_code, name, city, elora_institute_id FROM client WHERE id = :id")
			.param("id", clientId)
			.query((rs, n) -> new Client(rs.getLong("id"), rs.getString("client_code"), rs.getString("name"),
					rs.getString("city"), rs.getString("elora_institute_id")))
			.optional()
			.orElseThrow(() -> notFound("Client"));
		List<Machine> machines = jdbc.sql("""
				SELECT id, modality, make, model, serial_no, aerb_equipment_id, licence_reg_no
				FROM equipment WHERE client_id = :id
				ORDER BY status = 'DECOMMISSIONED', modality, serial_no, id""")
			.param("id", clientId)
			.query((rs, n) -> new Machine(rs.getLong("id"), rs.getString("modality"), rs.getString("make"),
					rs.getString("model"), rs.getString("serial_no"), rs.getString("aerb_equipment_id"),
					rs.getString("licence_reg_no")))
			.list();
		List<Credential> credentials = jdbc.sql("""
				SELECT id, equipment_id, portal, login_url, username, notes, password_changed_at
				FROM vault_credential WHERE client_id = :id
				ORDER BY portal, username, id""")
			.param("id", clientId)
			.query((rs, n) -> new Credential(rs.getLong("id"), rs.getObject("equipment_id", Long.class),
					rs.getString("portal"), rs.getString("login_url"), rs.getString("username"), rs.getString("notes"),
					rs.getObject("password_changed_at", OffsetDateTime.class)))
			.list();
		return new ClientVault(client, machines, credentials);
	}

	@Transactional
	public long create(SessionUser user, CredentialForm form, ClientInfo from) {
		access.requireAdmin(user);
		CredentialForm clean = validate(form);
		if (clean.password() == null) {
			throw invalid("password", "Enter the password");
		}
		if (clean.clientId() == null || jdbc.sql("SELECT count(*) FROM client WHERE id = :id")
			.param("id", clean.clientId())
			.query(Long.class)
			.single() == 0) {
			throw notFound("Client");
		}
		if (clean.equipmentId() != null && jdbc.sql("SELECT count(*) FROM equipment WHERE id = :id AND client_id = :client")
			.param("id", clean.equipmentId())
			.param("client", clean.clientId())
			.query(Long.class)
			.single() == 0) {
			throw notFound("Machine");
		}
		// The id is taken first, because the encrypted password is tied to it.
		long id = jdbc.sql("SELECT nextval(pg_get_serial_sequence('vault_credential', 'id'))").query(Long.class).single();
		jdbc.sql("""
				INSERT INTO vault_credential (id, client_id, equipment_id, portal, login_url, username, password_enc,
				                              notes, created_by, updated_by)
				OVERRIDING SYSTEM VALUE
				VALUES (:id, :client, :equipment, :portal, :url, :username, :password, :notes, :user, :user)""")
			.param("id", id)
			.param("client", clean.clientId())
			.param("equipment", clean.equipmentId(), Types.BIGINT)
			.param("portal", clean.portal())
			.param("url", clean.loginUrl(), Types.VARCHAR)
			.param("username", clean.username())
			.param("password", seal(clean.password(), id))
			.param("notes", clean.notes(), Types.VARCHAR)
			.param("user", user.id())
			.update();
		audit.record(user, "CREDENTIAL_ADDED", from, id, clean.clientId(), clean.equipmentId(),
				Map.of("portal", clean.portal()));
		return id;
	}

	@Transactional
	public void update(SessionUser user, long id, CredentialForm form, ClientInfo from) {
		access.requireAdmin(user);
		CredentialForm clean = validate(form);
		Owner owner = owner(id);
		boolean newPassword = clean.password() != null;
		jdbc.sql("""
				UPDATE vault_credential
				SET portal = :portal, login_url = :url, username = :username, notes = :notes,
				    password_enc = coalesce(:password, password_enc),
				    password_changed_at = CASE WHEN :changed THEN now() ELSE password_changed_at END,
				    updated_by = :user, updated_at = now()
				WHERE id = :id""")
			.param("portal", clean.portal())
			.param("url", clean.loginUrl(), Types.VARCHAR)
			.param("username", clean.username())
			.param("notes", clean.notes(), Types.VARCHAR)
			.param("password", newPassword ? seal(clean.password(), id) : null, Types.BINARY)
			.param("changed", newPassword)
			.param("user", user.id())
			.param("id", id)
			.update();
		audit.record(user, "CREDENTIAL_CHANGED", from, id, owner.clientId(), owner.equipmentId(),
				Map.of("portal", clean.portal(), "passwordChanged", newPassword));
	}

	@Transactional
	public void delete(SessionUser user, long id, ClientInfo from) {
		access.requireAdmin(user);
		Owner owner = owner(id);
		jdbc.sql("DELETE FROM vault_credential WHERE id = :id").param("id", id).update();
		audit.record(user, "CREDENTIAL_DELETED", from, id, owner.clientId(), owner.equipmentId(), null);
	}

	/** The encrypted password is tied to its row, so it cannot be moved under another login. */
	private byte[] seal(String password, long id) {
		return crypto.encrypt(password.getBytes(StandardCharsets.UTF_8), purpose(id));
	}

	private static String purpose(long id) {
		return "password:" + id;
	}

	/** An ILIKE pattern that finds the text itself, wildcards in it included. */
	private static String containing(String text) {
		return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
	}

	private Owner owner(long id) {
		return jdbc.sql("SELECT client_id, equipment_id FROM vault_credential WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query((rs, n) -> new Owner(rs.getLong("client_id"), rs.getObject("equipment_id", Long.class)))
			.optional()
			.orElseThrow(() -> notFound("Login"));
	}

	private static CredentialForm validate(CredentialForm form) {
		if (form.portal() == null || !PORTALS.contains(form.portal())) {
			throw invalid("portal", "Choose the portal");
		}
		String url = text(form.loginUrl(), "loginUrl", 300);
		// Only web addresses, because the page turns this into a link.
		if (url != null && !url.matches("(?i)https?://\\S+")) {
			throw invalid("loginUrl", "Start the address with https:// or http://");
		}
		String username = text(form.username(), "username", 150);
		if (username == null) {
			throw invalid("username", "Enter the username");
		}
		// A password is kept exactly as typed, spaces included.
		String password = form.password() == null || form.password().isEmpty() ? null : form.password();
		if (password != null && password.length() > 200) {
			throw invalid("password", "Use 200 characters or fewer");
		}
		return new CredentialForm(form.clientId(), form.equipmentId(), form.portal(), url, username, password,
				text(form.notes(), "notes", 500));
	}

	private static String text(String value, String field, int max) {
		if (value == null || value.isBlank()) {
			return null;
		}
		String clean = value.strip();
		if (clean.length() > max) {
			throw invalid(field, "Use " + max + " characters or fewer");
		}
		return clean;
	}

	private static VaultException invalid(String field, String message) {
		return new VaultException(HttpStatus.BAD_REQUEST, message, field);
	}

	private static VaultException notFound(String what) {
		return new VaultException(HttpStatus.NOT_FOUND, what + " not found", null);
	}
}
