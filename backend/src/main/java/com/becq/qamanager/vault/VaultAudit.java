package com.becq.qamanager.vault;

import java.sql.Types;
import java.util.Map;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import tools.jackson.databind.json.JsonMapper;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Writes to vault_audit. Never put a password, secret or code in the details. */
@Service
public class VaultAudit {

	private final JdbcClient jdbc;
	private final JsonMapper json;

	public VaultAudit(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	public void record(SessionUser user, String action, ClientInfo from, Map<String, ?> details) {
		record(user, action, from, null, null, null, details);
	}

	/** For what happens to one login. */
	public void record(SessionUser user, String action, ClientInfo from, Long credentialId, Long clientId,
			Long equipmentId, Map<String, ?> details) {
		jdbc.sql("""
				INSERT INTO vault_audit (user_id, username, action, credential_id, client_id, equipment_id, details, ip_address)
				VALUES (:userId, :username, :action, :credentialId, :clientId, :equipmentId, CAST(:details AS jsonb), :ip)""")
			.param("userId", user.id())
			.param("username", user.username())
			.param("action", action)
			.param("credentialId", credentialId, Types.BIGINT)
			.param("clientId", clientId, Types.BIGINT)
			.param("equipmentId", equipmentId, Types.BIGINT)
			.param("details", details == null ? null : json.writeValueAsString(details), Types.VARCHAR)
			.param("ip", from.ip(), Types.VARCHAR)
			.update();
	}
}
