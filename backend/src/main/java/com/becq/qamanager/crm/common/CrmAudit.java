package com.becq.qamanager.crm.common;

import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import tools.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Records changes in the caller's transaction, so a change and its audit row are saved or lost together. */
@Service
public class CrmAudit {

	public static final String CLIENT = "CLIENT";
	public static final String EQUIPMENT = "EQUIPMENT";
	public static final String REQUEST = "SERVICE_REQUEST";

	private final JdbcClient jdbc;
	private final ObjectMapper json;

	public CrmAudit(JdbcClient jdbc, ObjectMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	@Transactional(propagation = Propagation.MANDATORY)
	public void record(SessionUser user, String action, String entity, long entityId, Map<String, ?> details) {
		jdbc.sql("""
				INSERT INTO crm_audit (user_id, action, entity, entity_id, details)
				VALUES (:userId, :action, :entity, :entityId, CAST(:details AS jsonb))""")
			.param("userId", user.id())
			.param("action", action)
			.param("entity", entity)
			.param("entityId", entityId)
			.param("details", json.writeValueAsString(details))
			.update();
	}
}
