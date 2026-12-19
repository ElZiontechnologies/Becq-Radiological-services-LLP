package com.becq.qamanager.crm.approval;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import tools.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Opens cards in the approval inbox; used by everything that suggests a change. */
@Service
public class ApprovalStore {

	private final JdbcClient jdbc;
	private final ObjectMapper json;

	public ApprovalStore(JdbcClient jdbc, ObjectMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/**
	 * Opens a card, unless one is already open for the same kind and subject (then its payload is brought up to date).
	 *
	 * @return the card's id
	 */
	@Transactional
	public long ask(String kind, String subject, String groupKey, Map<String, ?> payload, List<String> reasons, String source,
			SessionUser user) {
		Long open = jdbc.sql("SELECT id FROM approval WHERE kind = :kind AND subject = :subject AND status = 'PENDING'")
			.param("kind", kind).param("subject", subject).query(Long.class).optional().orElse(null);
		if (open != null) {
			jdbc.sql("UPDATE approval SET payload = CAST(:payload AS jsonb), reasons = CAST(:reasons AS jsonb), group_key = :group WHERE id = :id")
				.param("payload", json.writeValueAsString(payload)).param("reasons", json.writeValueAsString(reasons))
				.param("group", groupKey).param("id", open).update();
			return open;
		}
		return jdbc.sql("""
				INSERT INTO approval (kind, subject, group_key, payload, reasons, source, created_by)
				VALUES (:kind, :subject, :group, CAST(:payload AS jsonb), CAST(:reasons AS jsonb), :source, :user)
				RETURNING id""")
			.param("kind", kind).param("subject", subject).param("group", groupKey)
			.param("payload", json.writeValueAsString(payload)).param("reasons", json.writeValueAsString(reasons))
			.param("source", source).param("user", user.id())
			.query(Long.class).single();
	}

	/** Whether the same question about the same subject was turned down before (then it is not asked again). */
	public boolean turnedDown(String kind, String subject, String detailKey, String detail) {
		return jdbc.sql("""
				SELECT count(*) FROM approval
				WHERE kind = :kind AND subject = :subject AND status = 'REJECTED' AND payload ->> :key IS NOT DISTINCT FROM :detail""")
			.param("kind", kind).param("subject", subject).param("key", detailKey).param("detail", detail)
			.query(Integer.class).single() > 0;
	}
}
