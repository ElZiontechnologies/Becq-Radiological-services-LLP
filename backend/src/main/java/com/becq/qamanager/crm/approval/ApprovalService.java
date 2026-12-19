package com.becq.qamanager.crm.approval;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientCategories;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The admin approval inbox. Every suggested change to client data is a card here, and nothing changes until an
 * administrator decides. A decision can be undone for {@value #UNDO_DAYS} days: an approval is reversed, a rejection is
 * opened again.
 *
 * <p>Kinds handled here: CATEGORY (move a client to the Type its name suggests) and NEW_CATEGORY (the name suggests a
 * Type that does not exist yet: make it, or send the category to an existing Type).
 */
@Service
public class ApprovalService {

	public static final int UNDO_DAYS = 7;
	private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
	};

	private final JdbcClient jdbc;
	private final ObjectMapper json;
	private final ClientCategories categories;
	private final ClientService clients;
	private final CrmAudit audit;

	public ApprovalService(JdbcClient jdbc, ObjectMapper json, ClientCategories categories, ClientService clients,
			CrmAudit audit) {
		this.jdbc = jdbc;
		this.json = json;
		this.categories = categories;
		this.clients = clients;
		this.audit = audit;
	}

	static void requireAdmin(SessionUser user) {
		if (!"ADMIN".equals(user.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can see and decide approvals", null);
		}
	}

	/* ---------- Reading ---------- */

	/** How many cards wait, for the sidebar. */
	public int pendingCount(SessionUser user) {
		if (!"ADMIN".equals(user.role())) {
			return 0;
		}
		return jdbc.sql("SELECT count(*) FROM approval WHERE status = 'PENDING'").query(Integer.class).single();
	}

	/**
	 * @param open true: the cards waiting; false: the decisions, newest first, with whether each can still be undone
	 * @param kind one kind, or null for all
	 */
	public Map<String, Object> list(boolean open, String kind, SessionUser user) {
		requireAdmin(user);
		List<Map<String, Object>> items = jdbc.sql("""
				SELECT a.id, a.kind, a.subject, a.group_key AS "groupKey", a.payload::text AS payload, a.reasons::text AS reasons,
				       a.source, a.status, a.decision, a.result::text AS result, a.created_at AS "createdAt",
				       a.decided_at AS "decidedAt", u.full_name AS "decidedBy",
				       (a.decided_at > now() - make_interval(days => :days)) AS "canUndo"
				FROM approval a LEFT JOIN app_user u ON u.id = a.decided_by
				WHERE (CASE WHEN :open THEN a.status = 'PENDING' ELSE a.status <> 'PENDING' END)
				  AND (CAST(:kind AS text) IS NULL OR a.kind = :kind)
				ORDER BY CASE WHEN :open THEN a.id END, a.decided_at DESC NULLS LAST, a.id DESC
				LIMIT 500""")
			.param("open", open)
			.param("kind", kind == null || kind.isBlank() ? null : kind)
			.param("days", UNDO_DAYS)
			.query(JsonRow.MAPPER)
			.list();
		items.forEach(row -> {
			row.put("payload", read((String) row.get("payload")));
			row.put("reasons", json.readValue((String) row.get("reasons"), List.class));
			row.put("result", row.get("result") == null ? null : read((String) row.get("result")));
		});
		Map<String, Object> counts = new LinkedHashMap<>();
		jdbc.sql("SELECT kind, count(*) AS n FROM approval WHERE status = 'PENDING' GROUP BY kind")
			.query(rs -> {
				counts.put(rs.getString("kind"), rs.getLong("n"));
			});
		return Map.of("items", items, "pending", counts);
	}

	private Map<String, Object> read(String text) {
		return json.readValue(text, MAP);
	}

	/* ---------- Asking ---------- */

	/**
	 * Opens a card, unless one is already open for the same kind and subject (then its payload is brought up to date) or
	 * the same question was turned down before.
	 *
	 * @return the card's id, or null when none was opened
	 */
	@Transactional
	public Long ask(String kind, String subject, String groupKey, Map<String, ?> payload, List<String> reasons, String source,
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
	private boolean turnedDown(String kind, String subject, String detailKey, String detail) {
		return jdbc.sql("""
				SELECT count(*) FROM approval
				WHERE kind = :kind AND subject = :subject AND status = 'REJECTED' AND payload ->> :key IS NOT DISTINCT FROM :detail""")
			.param("kind", kind).param("subject", subject).param("key", detailKey).param("detail", detail)
			.query(Integer.class).single() > 0;
	}

	/**
	 * Looks at every client's name and asks about each one whose name suggests another Type, and about every suggested
	 * category that has no Type yet. Changes nothing by itself.
	 *
	 * @return how many cards were opened or brought up to date
	 */
	@Transactional
	public Map<String, Object> checkCategories(SessionUser user) {
		requireAdmin(user);
		List<ClientCategories.Rule> rules = categories.rules();
		Map<String, String> typeNames = new HashMap<>();
		jdbc.sql("SELECT code, name FROM client_folder").query(rs -> {
			typeNames.put(rs.getString("code"), rs.getString("name"));
		});
		int moves = 0;
		Map<Long, List<Map<String, Object>>> unmade = new LinkedHashMap<>();
		Map<Long, String> unmadeName = new HashMap<>();
		List<Map<String, Object>> all = jdbc.sql("SELECT id, name, city, type FROM client ORDER BY serial_no")
			.query(JsonRow.MAPPER).list();
		for (Map<String, Object> c : all) {
			ClientCategories.Suggestion s = ClientCategories.suggest((String) c.get("name"), rules);
			if (s == null) {
				continue;
			}
			if (s.folderCode() == null) {
				unmade.computeIfAbsent(s.categoryId(), k -> new ArrayList<>()).add(client(c, s.word()));
				unmadeName.put(s.categoryId(), s.category());
			}
			else if (!s.folderCode().equals(c.get("type"))) {
				moves += askMove(c, s, typeNames, "Check categories", user) ? 1 : 0;
			}
		}
		int newTypes = 0;
		for (Map.Entry<Long, List<Map<String, Object>>> e : unmade.entrySet()) {
			String subject = "category:" + e.getKey();
			if (turnedDown("NEW_CATEGORY", subject, "category", unmadeName.get(e.getKey()))) {
				continue;
			}
			Map<String, Object> payload = new LinkedHashMap<>();
			payload.put("categoryId", e.getKey());
			payload.put("category", unmadeName.get(e.getKey()));
			payload.put("clients", e.getValue());
			ask("NEW_CATEGORY", subject, null, payload, List.of(), "Check categories", user);
			newTypes++;
		}
		return Map.of("moves", moves, "newTypes", newTypes);
	}

	private static Map<String, Object> client(Map<String, Object> c, String word) {
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("id", c.get("id"));
		out.put("name", c.get("name"));
		out.put("city", c.get("city"));
		out.put("word", word);
		return out;
	}

	/** One CATEGORY card: move this client to the Type its name suggests. False when that was turned down before. */
	private boolean askMove(Map<String, Object> c, ClientCategories.Suggestion s, Map<String, String> typeNames, String source,
			SessionUser user) {
		String subject = "client:" + c.get("id");
		if (turnedDown("CATEGORY", subject, "toCode", s.folderCode())) {
			return false;
		}
		Map<String, Object> payload = new LinkedHashMap<>();
		payload.put("clientId", c.get("id"));
		payload.put("clientName", c.get("name"));
		payload.put("city", c.get("city"));
		payload.put("fromCode", c.get("type"));
		payload.put("fromName", typeNames.get((String) c.get("type")));
		payload.put("toCode", s.folderCode());
		payload.put("toName", typeNames.getOrDefault(s.folderCode(), s.folderName()));
		payload.put("category", s.category());
		payload.put("word", s.word());
		ask("CATEGORY", subject, "CATEGORY:" + s.folderCode(), payload, List.of("Name has \u201c" + s.word() + "\u201d"), source,
				user);
		return true;
	}

	/* ---------- Deciding ---------- */

	private record Card(long id, String kind, String subject, String status, Map<String, Object> payload,
			Map<String, Object> result, boolean recent) {
	}

	private Card card(long id) {
		return jdbc.sql("""
				SELECT id, kind, subject, status, payload::text AS payload, result::text AS result,
				       COALESCE(decided_at > now() - make_interval(days => :days), false) AS recent
				FROM approval WHERE id = :id FOR UPDATE""")
			.param("id", id)
			.param("days", UNDO_DAYS)
			.query((rs, n) -> new Card(rs.getLong("id"), rs.getString("kind"), rs.getString("subject"), rs.getString("status"),
					read(rs.getString("payload")), rs.getString("result") == null ? null : read(rs.getString("result")),
					rs.getBoolean("recent")))
			.optional()
			.orElseThrow(() -> ApiException.invalid("id", "This card no longer exists"));
	}

	/**
	 * Decides several cards the same way (a group's Approve all). Each card is decided in its own transaction by the
	 * caller, so one that fails leaves the others decided.
	 *
	 * @param decision APPROVE or REJECT; for NEW_CATEGORY: CREATE (make the Type) or USE (choice = an existing Type)
	 * @param choice   CATEGORY: another Type than the suggested one; NEW_CATEGORY with USE: the Type to use
	 */
	@Transactional
	public Map<String, Object> decide(long id, String decision, String choice, SessionUser user) {
		requireAdmin(user);
		Card card = card(id);
		if (!"PENDING".equals(card.status())) {
			throw ApiException.invalid("id", "This card was decided already");
		}
		String d = decision == null ? "" : decision;
		Map<String, Object> result;
		String status = "APPROVED";
		if ("REJECT".equals(d)) {
			result = Map.of();
			status = "REJECTED";
		}
		else {
			result = switch (card.kind()) {
				case "CATEGORY" -> moveClient(card, "APPROVE".equals(d) ? choice : null, user, d);
				case "NEW_CATEGORY" -> makeType(card, d, choice, user);
				default -> throw ApiException.invalid("kind", "This kind of card is decided in its own place");
			};
		}
		jdbc.sql("""
				UPDATE approval SET status = :status, decision = :decision, result = CAST(:result AS jsonb),
				       decided_by = :user, decided_at = now()
				WHERE id = :id""")
			.param("status", status).param("decision", d).param("result", json.writeValueAsString(result))
			.param("user", user.id()).param("id", id).update();
		return Map.of("id", id, "status", status);
	}

	private Map<String, Object> moveClient(Card card, String choice, SessionUser user, String decision) {
		if (!"APPROVE".equals(decision)) {
			throw ApiException.invalid("decision", "Choose Approve or Keep as it is");
		}
		long clientId = ((Number) card.payload().get("clientId")).longValue();
		String to = choice == null || choice.isBlank() ? (String) card.payload().get("toCode") : choice;
		requireType(to);
		String before = jdbc.sql("SELECT type FROM client WHERE id = :id FOR UPDATE").param("id", clientId).query(String.class)
			.optional().orElseThrow(() -> ApiException.invalid("id", "This client was deleted"));
		jdbc.sql("UPDATE client SET type = :to WHERE id = :id").param("to", to).param("id", clientId).update();
		audit.record(user, "UPDATE", CrmAudit.CLIENT, clientId, Map.of("type", to, "approval", card.id()));
		return Map.of("clientId", clientId, "previousType", before, "type", to);
	}

	private Map<String, Object> makeType(Card card, String decision, String choice, SessionUser user) {
		long categoryId = ((Number) card.payload().get("categoryId")).longValue();
		String category = (String) card.payload().get("category");
		String code;
		boolean made;
		if ("CREATE".equals(decision)) {
			code = (String) clients.addFolder(category, user).get("code");
			made = true;
		}
		else if ("USE".equals(decision)) {
			requireType(choice);
			code = choice;
			made = false;
		}
		else {
			throw ApiException.invalid("decision", "Choose Create, Use an existing type or Ignore");
		}
		categories.fill(categoryId, code);
		// Each of its clients is now a normal card: move it there or not, one by one or all together.
		Map<String, String> typeNames = new HashMap<>();
		jdbc.sql("SELECT code, name FROM client_folder").query(rs -> {
			typeNames.put(rs.getString("code"), rs.getString("name"));
		});
		ClientCategories.Suggestion s = null;
		List<Long> asked = new ArrayList<>();
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> listed = (List<Map<String, Object>>) card.payload().getOrDefault("clients", List.of());
		for (Map<String, Object> c : listed) {
			long id = ((Number) c.get("id")).longValue();
			Map<String, Object> now = jdbc.sql("SELECT id, name, city, type FROM client WHERE id = :id").param("id", id)
				.query(JsonRow.MAPPER).optional().orElse(null);
			if (now == null || code.equals(now.get("type"))) {
				continue;
			}
			s = new ClientCategories.Suggestion(categoryId, category, code, typeNames.get(code), (String) c.get("word"));
			if (askMove(now, s, typeNames, "New type " + typeNames.get(code), user)) {
				asked.add(id);
			}
		}
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("folderCode", code);
		result.put("made", made);
		result.put("clients", asked);
		return result;
	}

	private void requireType(String code) {
		if (code == null || jdbc.sql("SELECT count(*) FROM client_folder WHERE code = :code").param("code", code)
			.query(Integer.class).single() == 0) {
			throw ApiException.invalid("choice", "Choose a type that exists");
		}
	}

	/* ---------- Undo ---------- */

	/** Reverses an approval or opens a rejected card again, within {@value #UNDO_DAYS} days. */
	@Transactional
	public void undo(long id, SessionUser user) {
		requireAdmin(user);
		Card card = card(id);
		if ("PENDING".equals(card.status())) {
			throw ApiException.invalid("id", "This card is still waiting");
		}
		if (!card.recent()) {
			throw ApiException.invalid("id", "Only decisions of the last " + UNDO_DAYS + " days can be undone");
		}
		if (jdbc.sql("SELECT count(*) FROM approval WHERE kind = :kind AND subject = :subject AND status = 'PENDING'")
			.param("kind", card.kind()).param("subject", card.subject()).query(Integer.class).single() > 0) {
			throw ApiException.invalid("id", "The same question is waiting again in the inbox: decide that one instead");
		}
		if ("APPROVED".equals(card.status())) {
			switch (card.kind()) {
				case "CATEGORY" -> undoMove(card, user);
				case "NEW_CATEGORY" -> undoType(card, user);
				default -> throw ApiException.invalid("kind", "This kind of card is undone in its own place");
			}
		}
		jdbc.sql("""
				UPDATE approval SET status = 'PENDING', decision = NULL, result = NULL, decided_by = NULL, decided_at = NULL
				WHERE id = :id""")
			.param("id", id).update();
	}

	private void undoMove(Card card, SessionUser user) {
		long clientId = ((Number) card.result().get("clientId")).longValue();
		String now = jdbc.sql("SELECT type FROM client WHERE id = :id FOR UPDATE").param("id", clientId).query(String.class)
			.optional().orElseThrow(() -> ApiException.invalid("id", "This client was deleted"));
		if (!Objects.equals(now, card.result().get("type"))) {
			throw ApiException.invalid("id", "The client's type was changed again since; change it on the client instead");
		}
		String back = (String) card.result().get("previousType");
		requireType(back);
		jdbc.sql("UPDATE client SET type = :to WHERE id = :id").param("to", back).param("id", clientId).update();
		audit.record(user, "UPDATE", CrmAudit.CLIENT, clientId, Map.of("type", back, "approvalUndone", card.id()));
	}

	private void undoType(Card card, SessionUser user) {
		String code = (String) card.result().get("folderCode");
		@SuppressWarnings("unchecked")
		List<Number> asked = (List<Number>) card.result().getOrDefault("clients", List.of());
		for (Number clientId : asked) {
			String subject = "client:" + clientId.longValue();
			if (jdbc.sql("""
					SELECT count(*) FROM approval
					WHERE kind = 'CATEGORY' AND subject = :subject AND status = 'APPROVED' AND result ->> 'type' = :code""")
				.param("subject", subject).param("code", code).query(Integer.class).single() > 0) {
				throw ApiException.invalid("id", "Some of its clients were moved already: undo those cards first");
			}
			jdbc.sql("DELETE FROM approval WHERE kind = 'CATEGORY' AND subject = :subject AND status = 'PENDING' AND payload ->> 'toCode' = :code")
				.param("subject", subject).param("code", code).update();
		}
		long categoryId = ((Number) card.payload().get("categoryId")).longValue();
		categories.fill(categoryId, null);
		if (Boolean.TRUE.equals(card.result().get("made"))
				&& jdbc.sql("SELECT count(*) FROM client WHERE type = :code").param("code", code).query(Integer.class).single() == 0) {
			jdbc.sql("UPDATE client_category SET folder_code = NULL WHERE folder_code = :code").param("code", code).update();
			jdbc.sql("DELETE FROM client_folder WHERE code = :code").param("code", code).update();
		}
	}
}
