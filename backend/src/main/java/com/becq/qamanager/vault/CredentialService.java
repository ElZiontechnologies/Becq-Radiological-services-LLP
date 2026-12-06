package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.sql.Types;
import java.util.List;
import java.util.Map;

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

	/** Every login is for the AERB eLORA portal, which has one address for all clients and machines. */
	static final String PORTAL = "AERB_ELORA";
	static final String LOGIN_URL = "https://elora.aerb.gov.in/ELORA/populateLoginAction.htm";

	public enum Use {
		SHOW, COPY
	}

	/** A client to choose when adding a login. */
	public record ClientOption(long id, String code, String name) {
	}

	public record Machine(long id, String modality, String make, String model, String serialNo,
			String aerbEquipmentId, String licenceRegNo) {
	}

	/** A saved login with the client and machine it belongs to, as one table row. */
	public record LoginRow(long id, String clientName, String eloraInstituteId, Long equipmentId, String modality,
			String make, String model, String serialNo, String aerbEquipmentId, String licenceRegNo, String portal,
			String loginUrl, String username) {
	}

	/** The registration IDs of a client and its machines, shown beside the form. */
	public record ClientDetails(String eloraInstituteId, List<Machine> machines) {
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

	public List<ClientOption> clients() {
		return jdbc.sql("SELECT id, client_code, name FROM client ORDER BY name, id")
			.query((rs, n) -> new ClientOption(rs.getLong("id"), rs.getString("client_code"), rs.getString("name")))
			.list();
	}

	public ClientDetails client(long clientId) {
		// A client may have no eLORA ID, so the row is checked for, not the value.
		String elora = jdbc.sql("SELECT coalesce(elora_institute_id, '') FROM client WHERE id = :id")
			.param("id", clientId)
			.query(String.class)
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
		return new ClientDetails(elora, machines);
	}

	/** Every saved login, searchable by client, username, serial number or registration ID. */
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
				SELECT v.id, c.name, c.elora_institute_id, v.equipment_id, e.modality, e.make, e.model, e.serial_no,
				       e.aerb_equipment_id, e.licence_reg_no, v.portal, v.login_url, v.username
				""" + from + "ORDER BY c.name, e.serial_no NULLS FIRST, v.portal, v.id LIMIT :size OFFSET :offset")
			.param("all", text.isEmpty())
			.param("like", containing(text))
			.param("size", Paged.SIZE)
			.param("offset", (shown - 1) * Paged.SIZE)
			.query((rs, n) -> new LoginRow(rs.getLong("id"), rs.getString("name"), rs.getString("elora_institute_id"),
					rs.getObject("equipment_id", Long.class), rs.getString("modality"), rs.getString("make"),
					rs.getString("model"), rs.getString("serial_no"), rs.getString("aerb_equipment_id"),
					rs.getString("licence_reg_no"), rs.getString("portal"), rs.getString("login_url"),
					rs.getString("username")))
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

	@Transactional
	public long create(SessionUser user, CredentialForm form, ClientInfo from) {
		access.requireAdmin(user);
		String username = username(form.username());
		String password = password(form.password());
		if (form.clientId() == null || jdbc.sql("SELECT count(*) FROM client WHERE id = :id")
			.param("id", form.clientId())
			.query(Long.class)
			.single() == 0) {
			throw notFound("Client");
		}
		if (form.equipmentId() != null && jdbc.sql("SELECT count(*) FROM equipment WHERE id = :id AND client_id = :client")
			.param("id", form.equipmentId())
			.param("client", form.clientId())
			.query(Long.class)
			.single() == 0) {
			throw notFound("Machine");
		}
		// The id is taken first, because the encrypted password is tied to it.
		long id = jdbc.sql("SELECT nextval(pg_get_serial_sequence('vault_credential', 'id'))").query(Long.class).single();
		jdbc.sql("""
				INSERT INTO vault_credential (id, client_id, equipment_id, portal, login_url, username, password_enc,
				                              created_by, updated_by)
				OVERRIDING SYSTEM VALUE
				VALUES (:id, :client, :equipment, :portal, :url, :username, :password, :user, :user)""")
			.param("id", id)
			.param("client", form.clientId())
			.param("equipment", form.equipmentId(), Types.BIGINT)
			.param("portal", PORTAL)
			.param("url", LOGIN_URL)
			.param("username", username)
			.param("password", seal(password, id))
			.param("user", user.id())
			.update();
		audit.record(user, "CREDENTIAL_ADDED", from, id, form.clientId(), form.equipmentId(), Map.of("portal", PORTAL));
		return id;
	}

	@Transactional
	public void updateUsername(SessionUser user, long id, String username, ClientInfo from) {
		access.requireAdmin(user);
		String clean = username(username);
		Owner owner = owner(id);
		jdbc.sql("UPDATE vault_credential SET username = :username, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("username", clean)
			.param("user", user.id())
			.param("id", id)
			.update();
		audit.record(user, "USERNAME_CHANGED", from, id, owner.clientId(), owner.equipmentId(), null);
	}

	@Transactional
	public void updatePassword(SessionUser user, long id, String password, ClientInfo from) {
		access.requireAdmin(user);
		String clean = password(password);
		Owner owner = owner(id);
		jdbc.sql("""
				UPDATE vault_credential
				SET password_enc = :password, password_changed_at = now(), updated_by = :user, updated_at = now()
				WHERE id = :id""")
			.param("password", seal(clean, id))
			.param("user", user.id())
			.param("id", id)
			.update();
		audit.record(user, "PASSWORD_CHANGED", from, id, owner.clientId(), owner.equipmentId(), null);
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

	private static String username(String value) {
		String username = text(value, "username", 150);
		if (username == null) {
			throw invalid("username", "Enter the username");
		}
		return username;
	}

	/** A password is kept exactly as typed, spaces included. */
	private static String password(String value) {
		if (value == null || value.isEmpty()) {
			throw invalid("password", "Enter the password");
		}
		if (value.length() > 200) {
			throw invalid("password", "Use 200 characters or fewer");
		}
		return value;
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
