package com.becq.qamanager.compliance.common;

import java.sql.Types;
import java.util.Map;

import tools.jackson.databind.json.JsonMapper;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Writes Compliance changes to compliance_audit. Call it inside the same transaction as the change,
 * so a change is never saved without its audit row.
 */
@Service
public class ComplianceAudit {

	private final JdbcClient jdbc;
	private final JsonMapper json;

	public ComplianceAudit(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	public void record(Long userId, String action, String entity, long entityId, Map<String, ?> details) {
		jdbc.sql("""
				INSERT INTO compliance_audit (user_id, action, entity, entity_id, details)
				VALUES (:userId, :action, :entity, :entityId, CAST(:details AS jsonb))""")
			.param("userId", userId, Types.BIGINT)
			.param("action", action)
			.param("entity", entity)
			.param("entityId", entityId)
			.param("details", details == null ? null : json.writeValueAsString(details), Types.VARCHAR)
			.update();
	}
}
