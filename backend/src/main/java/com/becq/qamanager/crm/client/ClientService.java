package com.becq.qamanager.crm.client;

import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.NumberSeriesService;
import com.becq.qamanager.crm.common.Paging;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.SharedSql;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Clients and their contacts. Clients are never deleted, only marked inactive, so their history stays readable. */
@Service
public class ClientService {

	private static final Set<String> NABH = Set.of("NOT_ACCREDITED", "ACCREDITED", "APPLIED");

	/** One row per client with its machine counts; health: RED any overdue or failed, AMBER any due soon or untested. */
	private static final String LIST_SQL = """
			WITH listed AS (
			    SELECT c.id, c.client_code AS "clientCode", c.name, c.name_norm, c.type, c.address, c.city, c.district, c.state, c.pin,
			           c.phone, c.email, c.gstin, c.srf_no AS "srfNo", c.elora_institute_id AS "eloraInstituteId", c.rso_name AS "rsoName",
			           c.nabh_status AS "nabhStatus", c.active, k.name AS "contactName", k.phone AS "contactPhone",
			           k.email AS "contactEmail", COALESCE(m.machines, 0) AS "machines", m.earliest_due AS "earliestDue",
			           CASE WHEN m.earliest_due < :today THEN 'OVERDUE'
			                WHEN m.earliest_due <= :soon THEN 'DUE_SOON'
			                WHEN m.earliest_due IS NOT NULL THEN 'VALID' END AS "earliestStatus",
			           CASE WHEN COALESCE(m.machines, 0) = 0 THEN 'NONE'
			                WHEN m.overdue > 0 OR m.failed > 0 THEN 'RED'
			                WHEN m.attention > 0 THEN 'AMBER'
			                ELSE 'GREEN' END AS "health"
			    FROM client c
			    LEFT JOIN (SELECT client_id, count(*) AS machines, min(next_due_date) AS earliest_due,
			                      count(*) FILTER (WHERE next_due_date < :today) AS overdue,
			                      count(*) FILTER (WHERE next_due_date IS NULL OR next_due_date <= :soon) AS attention,
			                      count(*) FILTER (WHERE
			""" + SharedSql.FAILED + """
			                      ) AS failed
			               FROM equipment e
			               WHERE status <> 'DECOMMISSIONED'
			               GROUP BY client_id) m ON m.client_id = c.id
			    LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
			    WHERE (CAST(:q AS text) IS NULL OR c.name_norm LIKE :q OR lower(c.city) LIKE :q
			           OR lower(c.gstin) LIKE :q OR lower(c.elora_institute_id) LIKE :q OR lower(c.srf_no) LIKE :q)
			      AND (CAST(:type AS text) IS NULL OR c.type = :type)
			      AND (CAST(:city AS text) IS NULL OR lower(c.city) = lower(:city))
			      AND (CAST(:active AS boolean) IS NULL OR c.active = :active)
			)
			SELECT *, count(*) OVER () AS total
			FROM listed
			WHERE (CAST(:health AS text) IS NULL OR "health" = :health)
			ORDER BY name_norm, id
			LIMIT :limit OFFSET :offset""";

	private final JdbcClient jdbc;
	private final NumberSeriesService numbers;
	private final CrmAudit audit;
	private final QaDates dates;
	private final ObjectProvider<OutstandingProvider> outstanding;

	public ClientService(JdbcClient jdbc, NumberSeriesService numbers, CrmAudit audit, QaDates dates,
			ObjectProvider<OutstandingProvider> outstanding) {
		this.jdbc = jdbc;
		this.numbers = numbers;
		this.audit = audit;
		this.dates = dates;
		this.outstanding = outstanding;
	}

	/* ---------- Reading ---------- */

	public Map<String, Object> list(String q, String type, String city, Boolean active, String health, int page) {
		return Paging.of(page, Paging.SIZE).run(p -> {
			List<Map<String, Object>> items = rows(q, type, city, active, health, p.limit(), p.offset());
			// Only there to sort by.
			items.forEach(row -> row.remove("name_norm"));
			addDueMachines(items);
			addExtra(items);
			return items;
		});
	}

	/** Which machines of each listed client need QA: failed, overdue, due soon or never tested, the most urgent first. */
	private void addDueMachines(List<Map<String, Object>> items) {
		if (items.isEmpty()) {
			return;
		}
		List<Map<String, Object>> due = dates.bind(jdbc.sql("""
				SELECT e.client_id AS "clientId", e.modality, e.make, e.model, e.serial_no AS "serialNo",
				       e.next_due_date AS "nextDueDate",
				""" + SharedSql.FAILED + """
				       AS failed
				FROM equipment e
				WHERE client_id IN (:ids) AND status <> 'DECOMMISSIONED'
				  AND (next_due_date IS NULL OR next_due_date <= :soon OR
				""" + SharedSql.FAILED + """
				  )
				ORDER BY failed DESC, next_due_date NULLS LAST, id"""))
			.param("ids", items.stream().map((row) -> row.get("id")).toList())
			.query(JsonRow.MAPPER)
			.list();
		items.forEach((row) -> row.put("dueMachines",
				due.stream().filter((machine) -> machine.get("clientId").equals(row.get("id"))).toList()));
	}

	public String exportCsv(String q, String type, String city, Boolean active, String health, SessionUser user) {
		Access.require(user, Access.EXPORT);
		List<Map<String, Object>> rows = rows(q, type, city, active, health, 20_000, 0);
		addExtra(rows);
		return ClientCsv.write(rows, columns());
	}

	/** The office's own columns, in the order they were added. */
	public List<String> columns() {
		return jdbc.sql("SELECT min(label) FROM client_extra GROUP BY lower(label) ORDER BY min(id)").query(String.class).list();
	}

	/** Puts each client's own columns on it as "extra": label → value. */
	private void addExtra(List<Map<String, Object>> items) {
		Map<Object, Map<String, Object>> byClient = new HashMap<>();
		items.forEach(row -> {
			Map<String, Object> extra = new LinkedHashMap<>();
			row.put("extra", extra);
			byClient.put(row.get("id"), extra);
		});
		if (items.isEmpty()) {
			return;
		}
		jdbc.sql("SELECT client_id, label, value FROM client_extra WHERE client_id IN (:ids) ORDER BY id")
			.param("ids", byClient.keySet())
			.query((rs) -> {
				byClient.get(rs.getLong("client_id")).put(rs.getString("label"), rs.getString("value"));
			});
	}

	/** Saves the given columns of a client; a blank value clears one, and those not given stay. */
	private void saveExtra(long id, Map<String, String> extra) {
		extra.forEach((label, value) -> {
			if (value == null) {
				jdbc.sql("DELETE FROM client_extra WHERE client_id = :id AND lower(label) = lower(:label)")
					.param("id", id)
					.param("label", label)
					.update();
				return;
			}
			// "beds" goes under the column another client already has as "Beds".
			jdbc.sql("""
					INSERT INTO client_extra (client_id, label, value)
					VALUES (:id, COALESCE((SELECT min(label) FROM client_extra WHERE lower(label) = lower(:label)), :label), :value)
					ON CONFLICT (client_id, lower(label)) DO UPDATE SET value = excluded.value""")
				.param("id", id)
				.param("label", label)
				.param("value", value)
				.update();
		});
	}

	private List<Map<String, Object>> rows(String q, String type, String city, Boolean active, String health, int limit,
			int offset) {
		return dates.bind(jdbc.sql(LIST_SQL))
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("type", Checks.blankToNull(type), Types.VARCHAR)
			.param("city", Checks.blankToNull(city), Types.VARCHAR)
			.param("active", active, Types.BOOLEAN)
			.param("health", Checks.blankToNull(health), Types.VARCHAR)
			.param("limit", limit)
			.param("offset", offset)
			.query(JsonRow.MAPPER)
			.list();
	}

	public Map<String, Object> get(long id, SessionUser user) {
		Map<String, Object> client = jdbc.sql("""
				SELECT id, client_code AS "clientCode", srf_no AS "srfNo", name, type, phone, email, address, city, district, state,
				       state_code AS "stateCode", pin, gstin, elora_institute_id AS "eloraInstituteId",
				       rso_name AS "rsoName", rso_approval_no AS "rsoApprovalNo", nabh_status AS "nabhStatus",
				       nabh_no AS "nabhNo", nabh_valid_until AS "nabhValidUntil",
				       nabh_next_assessment AS "nabhNextAssessment", active, inactive_reason AS "inactiveReason",
				       created_at AS "createdAt"
				FROM client
				WHERE id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(ClientService::notFound);
		addExtra(List.of(client));

		client.put("contacts", jdbc.sql("""
				SELECT id, name, designation, phone, email, is_primary AS "isPrimary"
				FROM client_contact
				WHERE client_id = :id
				ORDER BY is_primary DESC, id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());

		client.put("cards", dates.bind(jdbc.sql("""
				SELECT count(*) AS "equipment",
				       (SELECT count(*) FROM service_request
				        WHERE client_id = :id AND status IN
				""" + SharedSql.OPEN_STATUSES + """
				       ) AS "openRequests",
				""" + SharedSql.DUE_COUNTS + """
				FROM equipment e
				WHERE e.client_id = :id AND e.status <> 'DECOMMISSIONED'"""))
			.param("id", id)
			.query(JsonRow.MAPPER)
			.single());

		// Only changes to the client's own details; a call or note logged on its timeline is not an edit.
		client.put("lastEdited", jdbc.sql("""
				SELECT u.full_name AS "by", a.created_at AS "at", a.action
				FROM crm_audit a
				LEFT JOIN app_user u ON u.id = a.user_id
				WHERE a.entity = 'CLIENT' AND a.entity_id = :id
				  AND a.action IN ('CREATE', 'UPDATE', 'DEACTIVATE', 'REACTIVATE')
				ORDER BY a.created_at DESC, a.id DESC
				LIMIT 1""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElse(null));

		if (client.get("nabhNextAssessment") != null) {
			client.put("nabhMachinesDue", jdbc.sql("""
					SELECT count(*)
					FROM equipment e
					JOIN client c ON c.id = e.client_id
					WHERE c.id = :id AND e.status <> 'DECOMMISSIONED'
					  AND (e.next_due_date IS NULL OR e.next_due_date < c.nabh_next_assessment)""")
				.param("id", id)
				.query(Long.class)
				.single());
		}

		// Money is left out of the response for other roles, not just hidden on the page.
		if (Access.has(user, Access.OUTSTANDING_READ)) {
			OutstandingProvider accounts = outstanding.getIfAvailable();
			client.put("outstanding", accounts == null ? null : accounts.outstanding(id).orElse(null));
		}
		return client;
	}

	public List<Map<String, Object>> similar(String name) {
		if (name.strip().length() < 3) {
			return List.of();
		}
		return jdbc.sql("""
				SELECT id, client_code AS "clientCode", name, city
				FROM client
				WHERE similarity(name_norm, :name) > 0.3
				ORDER BY similarity(name_norm, :name) DESC, id
				LIMIT 5""")
			.param("name", Checks.normName(name))
			.query(JsonRow.MAPPER)
			.list();
	}

	/** For saving something under a client. It can't be made inactive until the caller's transaction ends. */
	@Transactional(propagation = Propagation.MANDATORY)
	public void requireActive(long id) {
		boolean active = jdbc.sql("SELECT active FROM client WHERE id = :id FOR SHARE")
			.param("id", id)
			.query(Boolean.class)
			.optional()
			.orElseThrow(() -> ApiException.invalid("clientId", "Client not found"));
		if (!active) {
			throw ApiException.invalid("clientId", "This client is inactive. Reactivate it first");
		}
	}

	/* ---------- Writing ---------- */

	@Transactional
	public Map<String, Object> create(ClientForm raw, SessionUser user) {
		return create(raw, false, user);
	}

	/** @param twice the user chose to add this client although the same one is already there */
	@Transactional
	public Map<String, Object> create(ClientForm raw, boolean twice, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		Valid form = validate(raw);
		requireFolder(form.type());
		if (!twice) {
			refuseDuplicate(form, 0);
		}
		String code = numbers.next("CLIENT", dates.today());
		long id = bind(jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, phone, email, address, city, district, state,
				                    state_code, pin, gstin, elora_institute_id, rso_name, rso_approval_no, nabh_status,
				                    nabh_no, nabh_valid_until, nabh_next_assessment, added_twice, created_by, updated_by)
				VALUES (:code, :name, :nameNorm, :type, :phone, :email, :address, :city, :district, :state,
				        :stateCode, :pin, :gstin, :elora, :rsoName, :rsoNo, :nabhStatus,
				        :nabhNo, :nabhUntil, :nabhNext, :twice, :userId, :userId)
				RETURNING id"""), form, user)
			.param("code", code)
			.param("twice", twice)
			.query(Long.class)
			.single();
		saveContacts(id, form.contacts());
		saveExtra(id, form.extra());
		audit.record(user, "CREATE", CrmAudit.CLIENT, id, Map.of("code", code, "name", form.name()));
		return Map.of("id", id, "clientCode", code);
	}

	@Transactional
	public Map<String, Object> update(long id, ClientForm raw, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		lock(id);
		Valid form = validate(raw);
		requireFolder(form.type());
		refuseDuplicate(form, id);
		bind(jdbc.sql("""
				UPDATE client SET name = :name, name_norm = :nameNorm, type = :type, phone = :phone, email = :email,
				    address = :address, city = :city, district = :district, state = :state, state_code = :stateCode,
				    pin = :pin, gstin = :gstin, elora_institute_id = :elora, rso_name = :rsoName,
				    rso_approval_no = :rsoNo, nabh_status = :nabhStatus, nabh_no = :nabhNo,
				    nabh_valid_until = :nabhUntil, nabh_next_assessment = :nabhNext,
				    updated_by = :userId, updated_at = now()
				WHERE id = :id"""), form, user)
			.param("id", id)
			.update();
		updateContacts(id, form.contacts());
		saveExtra(id, form.extra());
		audit.record(user, "UPDATE", CrmAudit.CLIENT, id, Map.of("name", form.name()));
		return Map.of("id", id);
	}

	@Transactional
	public Map<String, Object> deactivate(long id, String rawReason, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		String reason = Checks.reason(rawReason, 5, 300);
		if (!lock(id)) {
			throw ApiException.conflict(null, "This client is already inactive");
		}
		// BECQ to confirm (D2): open requests must be finished or cancelled before a client is made inactive.
		List<String> open = jdbc.sql("SELECT request_no FROM service_request WHERE client_id = :id AND status IN "
				+ SharedSql.OPEN_STATUSES + "ORDER BY id")
			.param("id", id)
			.query(String.class)
			.list();
		if (!open.isEmpty()) {
			throw ApiException.conflict(null, "Finish or cancel the open requests first: " + String.join(", ", open));
		}
		jdbc.sql("""
				UPDATE client SET active = FALSE, inactive_reason = :reason, updated_by = :userId, updated_at = now()
				WHERE id = :id""")
			.param("reason", reason)
			.param("userId", user.id())
			.param("id", id)
			.update();
		audit.record(user, "DEACTIVATE", CrmAudit.CLIENT, id, Map.of("reason", reason));
		return Map.of("id", id);
	}

	@Transactional
	public Map<String, Object> reactivate(long id, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		if (lock(id)) {
			throw ApiException.conflict(null, "This client is already active");
		}
		jdbc.sql("""
				UPDATE client SET active = TRUE, inactive_reason = NULL, updated_by = :userId, updated_at = now()
				WHERE id = :id""")
			.param("userId", user.id())
			.param("id", id)
			.update();
		audit.record(user, "REACTIVATE", CrmAudit.CLIENT, id, Map.of());
		return Map.of("id", id);
	}

	/**
	 * Deletes a client added by mistake. The person types the client's exact name, as GitHub asks for a repository's.
	 * A client with machines or requests is never deleted, so no history is lost: such a client is made inactive.
	 * Its contacts, sites, documents and timeline entries go with it; the audit log keeps who deleted what.
	 */
	@Transactional
	public Map<String, Object> delete(long id, String typedName, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		Map<String, Object> client = jdbc.sql("SELECT name, client_code FROM client WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(ClientService::notFound);
		String name = (String) client.get("name");
		if (typedName == null || !typedName.strip().equals(name)) {
			throw ApiException.invalid("confirm", "Type the client's name exactly as shown to delete it");
		}
		long machines = count("SELECT count(*) FROM equipment WHERE client_id = :id", id);
		long requests = count("SELECT count(*) FROM service_request WHERE client_id = :id", id);
		if (machines > 0 || requests > 0) {
			throw ApiException.conflict("confirm", name + " has " + machines + (machines == 1 ? " machine" : " machines") + " and "
					+ requests + (requests == 1 ? " request" : " requests") + ", so it can't be deleted. Mark it inactive instead");
		}
		for (String table : List.of("client_activity", "client_site", "client_contact", "client")) {
			jdbc.sql("DELETE FROM " + table + " WHERE " + (table.equals("client") ? "id" : "client_id") + " = :id").param("id", id).update();
		}
		audit.record(user, "DELETE", CrmAudit.CLIENT, id, Map.of("name", name, "clientCode", client.get("client_code")));
		return Map.of("id", id, "deleted", true);
	}

	private long count(String sql, long id) {
		return jdbc.sql(sql).param("id", id).query(Long.class).single();
	}

	/* ---------- Rules ---------- */

	private record Valid(String name, String nameNorm, String type, String phone, String email, String address,
			String city, String district, IndianStates.State state, String pin, String gstin, String elora,
			String rsoName, String rsoNo, String nabhStatus, String nabhNo, LocalDate nabhUntil, LocalDate nabhNext,
			List<ClientForm.Contact> contacts, Map<String, String> extra) {
	}

	/* ---------- Folders: the client types, and those the office adds ---------- */

	public List<Map<String, Object>> folders(SessionUser user) {
		boolean admin = "ADMIN".equals(user.role());
		return dates.bind(jdbc.sql("""
				SELECT f.code, f.name, f.subtitle, count(DISTINCT c.id) AS "clients", count(e.id) AS "machines",
				""" + SharedSql.DUE_COUNTS + """
				     , :admin AS "canDelete"
				FROM client_folder f
				LEFT JOIN client c ON c.type = f.code
				LEFT JOIN equipment e ON e.client_id = c.id AND
				""" + SharedSql.VISITED + """
				GROUP BY f.id
				ORDER BY f.id"""))
			.param("admin", admin)
			.query(JsonRow.MAPPER)
			.list();
	}

	@Transactional
	public Map<String, Object> addFolder(String raw, String second, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		String name = Checks.collapseSpaces(Checks.required(raw, 40, "name", "Folder name"));
		if (jdbc.sql("SELECT count(*) FROM client_folder WHERE lower(name) = lower(:name)")
			.param("name", name)
			.query(Integer.class)
			.single() > 0) {
			throw ApiException.invalid("name", "There is already a folder called " + name);
		}
		String subtitle = second == null ? "" : Checks.collapseSpaces(second);
		if (subtitle.length() > 60) {
			throw ApiException.invalid("subtitle", "Keep the sub name under 61 characters");
		}
		String code = "F" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(Locale.ROOT);
		jdbc.sql("INSERT INTO client_folder (code, name, subtitle) VALUES (:code, :name, :subtitle)")
			.param("code", code)
			.param("name", name)
			.param("subtitle", subtitle)
			.update();
		return Map.of("code", code, "name", name);
	}

	/** Changes the name and sub name of a folder. */
	@Transactional
	public void renameFolder(String code, String raw, String second, SessionUser user) {
		if (!"ADMIN".equals(user.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can rename a folder", null);
		}
		String name = Checks.collapseSpaces(Checks.required(raw, 40, "name", "Folder name"));
		String subtitle = second == null ? "" : Checks.collapseSpaces(second);
		if (subtitle.length() > 60) {
			throw ApiException.invalid("subtitle", "Keep the sub name under 61 characters");
		}
		if (jdbc.sql("SELECT count(*) FROM client_folder WHERE lower(name) = lower(:name) AND code <> :code")
			.param("name", name)
			.param("code", code)
			.query(Integer.class)
			.single() > 0) {
			throw ApiException.invalid("name", "There is already a folder called " + name);
		}
		if (jdbc.sql("UPDATE client_folder SET name = :name, subtitle = :subtitle WHERE code = :code")
			.param("name", name)
			.param("subtitle", subtitle)
			.param("code", code)
			.update() == 0) {
			throw ApiException.invalid("code", "Folder not found");
		}
	}

	/** Removes a folder. Its clients are moved to another folder first; none is ever deleted. */
	@Transactional
	public void deleteFolder(String code, String moveTo, SessionUser user) {
		if (!"ADMIN".equals(user.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can delete a folder", null);
		}
		if (jdbc.sql("SELECT count(*) FROM client_folder WHERE code = :code").param("code", code).query(Integer.class)
			.single() == 0) {
			throw ApiException.invalid("code", "Folder not found");
		}
		int clients = jdbc.sql("SELECT count(*) FROM client WHERE type = :code").param("code", code).query(Integer.class)
			.single();
		if (clients > 0) {
			if (moveTo == null || moveTo.isBlank() || code.equals(moveTo)) {
				throw ApiException.invalid("moveTo", "Choose the folder to move the clients to");
			}
			requireFolder(moveTo);
			jdbc.sql("UPDATE client SET type = :to WHERE type = :code").param("to", moveTo).param("code", code).update();
		}
		jdbc.sql("DELETE FROM client_folder WHERE code = :code").param("code", code).update();
	}

	private void requireFolder(String code) {
		if (jdbc.sql("SELECT count(*) FROM client_folder WHERE code = :code").param("code", code).query(Integer.class)
			.single() == 0) {
			throw ApiException.invalid("type", "Choose a valid type");
		}
	}

	/** No city or state is kept as empty text. */
	private static final IndianStates.State NO_STATE = new IndianStates.State("", "");

	/** The client's state; when it is left out, the GSTIN's first two digits tell it. */
	private static IndianStates.State state(ClientForm form) {
		if (Checks.blankToNull(form.state()) == null) {
			String gstin = GstinValidator.normalise(form.gstin());
			String code = gstin == null || gstin.length() < 2 ? "" : gstin.substring(0, 2);
			return IndianStates.nameOf(code).map(name -> new IndianStates.State(code, name)).orElse(NO_STATE);
		}
		return IndianStates.byName(Checks.required(form.state(), 60, "state", "State"))
			.orElseThrow(() -> ApiException.invalid("state", "Choose a valid state"));
	}

	private static Valid validate(ClientForm form) {
		String name = Checks.nameChars(Checks.collapseSpaces(Checks.required(form.name(), 150, "name", "Name")), "name", "Name");
		if (name.length() < 3) {
			throw ApiException.invalid("name", "Name must have at least 3 characters");
		}
		String type = Checks.required(form.type(), 20, "type", "Type");
		String city = Checks.blankToNull(form.city()) == null ? ""
				: Checks.nameChars(Checks.collapseSpaces(Checks.required(form.city(), 80, "city", "City")), "city", "City");
		IndianStates.State state = state(form);
		String pin = Checks.text(form.pin(), 6, "pin", "PIN");
		if (pin != null && !pin.matches("[1-9][0-9]{5}")) {
			throw ApiException.invalid("pin", "PIN must be 6 digits and can't start with 0");
		}
		GstinValidator.validate(form.gstin(), state).ifPresent(reason -> {
			throw ApiException.invalid("gstin", reason);
		});
		String nabhStatus = form.nabhStatus() == null ? "NOT_ACCREDITED"
				: Checks.oneOf(NABH, form.nabhStatus(), "nabhStatus", "NABH status");
		String nabhNo = Checks.text(form.nabhNo(), 60, "nabhNo", "NABH number");
		if (nabhStatus.equals("ACCREDITED")) {
			if (nabhNo == null) {
				throw ApiException.invalid("nabhNo", "Accredited clients need an NABH number");
			}
			if (form.nabhValidUntil() == null) {
				throw ApiException.invalid("nabhValidUntil", "Accredited clients need a valid-until date");
			}
		}
		LocalDate nabhValidUntil = Checks.date(form.nabhValidUntil(), "nabhValidUntil", "NABH valid until");
		LocalDate nabhNext = Checks.date(form.nabhNextAssessment(), "nabhNextAssessment", "Next NABH assessment");
		// A client that is not accredited has no NABH number or dates; old ones would show a wrong countdown.
		boolean none = nabhStatus.equals("NOT_ACCREDITED");
		return new Valid(name, Checks.normName(name), type, Checks.phone(form.phone(), "phone", "Phone"),
				email(form.email(), "email"),
				Checks.addressChars(Checks.text(form.address(), 500, "address", "Address"), "address", "Address"), city,
				Checks.nameChars(Checks.text(form.district(), 80, "district", "District"), "district", "District"), state, pin,
				GstinValidator.normalise(form.gstin()),
				Checks.text(form.eloraInstituteId(), 40, "eloraInstituteId", "eLORA ID"),
				Checks.text(form.rsoName(), 120, "rsoName", "RSO name"),
				Checks.text(form.rsoApprovalNo(), 60, "rsoApprovalNo", "RSO approval number"), nabhStatus,
				none ? null : nabhNo, none ? null : nabhValidUntil, none ? null : nabhNext,
				contacts(form.contacts()), extra(form.extra()));
	}

	/** Checked labels and values of the office's own columns; a blank value is null. */
	private static Map<String, String> extra(Map<String, String> raw) {
		if (raw == null) {
			return Map.of();
		}
		if (raw.size() > 60) {
			throw ApiException.invalid("extra", "A client can have at most 60 extra columns");
		}
		Map<String, String> result = new LinkedHashMap<>();
		raw.forEach((name, value) -> {
			String label = Checks.collapseSpaces(Checks.required(name, 60, "extra", "Column name"));
			// Portal logins belong in the Credential Manager, which encrypts them.
			if (label.toLowerCase(Locale.ROOT).matches(".*(passw|pwd).*")) {
				throw ApiException.invalid("extra", "Passwords can't be kept here. Use the Credential Manager");
			}
			result.put(label, Checks.text(value, 500, "extra", label));
		});
		return result;
	}

	private static List<ClientForm.Contact> contacts(List<ClientForm.Contact> raw) {
		if (raw == null || raw.isEmpty()) {
			return List.of();
		}
		if (raw.stream().anyMatch(Objects::isNull)) {
			throw ApiException.invalid("contacts", "A contact is empty");
		}
		if (raw.size() > 30) {
			throw ApiException.invalid("contacts", "A client can have at most 30 contacts");
		}
		long primaries = raw.stream().filter(ClientForm.Contact::primary).count();
		if (primaries > 1) {
			throw ApiException.invalid("contacts", "Only one contact can be the primary contact");
		}
		List<ClientForm.Contact> result = new ArrayList<>();
		for (int i = 0; i < raw.size(); i++) {
			ClientForm.Contact contact = raw.get(i);
			result.add(new ClientForm.Contact(Checks.required(contact.name(), 120, "contacts", "Contact name"),
					Checks.text(contact.designation(), 80, "contacts", "Designation"),
					Checks.phone(contact.phone(), "contacts", "Contact phone"), email(contact.email(), "contacts"),
					primaries == 0 ? i == 0 : contact.primary(), contact.id()));
		}
		return result;
	}

	private static String email(String value, String field) {
		String email = Checks.text(value, 150, field, "Email");
		if (email != null && !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
			throw ApiException.invalid(field, "Email address is not valid");
		}
		return email;
	}

	/** A client added twice on purpose, and the one it repeats, can still be edited; a new client may repeat neither. */
	private static final String NOT_ON_PURPOSE = """
			 AND (:ownId = 0 OR NOT (added_twice OR EXISTS (SELECT 1 FROM client own WHERE own.id = :ownId AND own.added_twice)))
			""";

	private void refuseDuplicate(Valid form, long ownId) {
		List<String> found = jdbc.sql("""
				SELECT client_code
				FROM client
				WHERE name_norm = :nameNorm AND id <> :ownId
				  AND ((lower(city) = lower(:city) AND (state = :state OR state = '' OR :state = ''))
				       OR (CAST(:gstin AS text) IS NOT NULL AND gstin = :gstin))
				""" + NOT_ON_PURPOSE + "LIMIT 1")
			.param("nameNorm", form.nameNorm())
			.param("ownId", ownId)
			.param("gstin", form.gstin(), Types.VARCHAR)
			.param("city", form.city())
			.param("state", form.state().name())
			.query(String.class)
			.list();
		if (!found.isEmpty()) {
			throw ApiException.conflict("name", "This client is already registered as " + found.getFirst());
		}
		if (form.elora() != null) {
			List<String> sameElora = jdbc.sql("""
					SELECT client_code
					FROM client
					WHERE lower(elora_institute_id) = lower(:elora) AND id <> :ownId
					""" + NOT_ON_PURPOSE + "LIMIT 1")
				.param("elora", form.elora())
				.param("ownId", ownId)
				.query(String.class)
				.list();
			if (!sameElora.isEmpty()) {
				throw ApiException.conflict("eloraInstituteId", "This eLORA ID is already registered as " + sameElora.getFirst());
			}
		}
	}

	/* ---------- Helpers ---------- */

	private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql, Valid form, SessionUser user) {
		return sql.param("name", form.name())
			.param("nameNorm", form.nameNorm())
			.param("type", form.type())
			.param("phone", form.phone(), Types.VARCHAR)
			.param("email", form.email(), Types.VARCHAR)
			.param("address", form.address(), Types.VARCHAR)
			.param("city", form.city())
			.param("district", form.district(), Types.VARCHAR)
			.param("state", form.state().name())
			.param("stateCode", form.state().code())
			.param("pin", form.pin(), Types.VARCHAR)
			.param("gstin", form.gstin(), Types.VARCHAR)
			.param("elora", form.elora(), Types.VARCHAR)
			.param("rsoName", form.rsoName(), Types.VARCHAR)
			.param("rsoNo", form.rsoNo(), Types.VARCHAR)
			.param("nabhStatus", form.nabhStatus())
			.param("nabhNo", form.nabhNo(), Types.VARCHAR)
			.param("nabhUntil", form.nabhUntil(), Types.DATE)
			.param("nabhNext", form.nabhNext(), Types.DATE)
			.param("userId", user.id());
	}

	private void saveContacts(long clientId, List<ClientForm.Contact> contacts) {
		for (ClientForm.Contact contact : contacts) {
			jdbc.sql("""
					INSERT INTO client_contact (client_id, name, designation, phone, email, is_primary)
					VALUES (:clientId, :name, :designation, :phone, :email, :isPrimary)""")
				.param("clientId", clientId)
				.param("name", contact.name())
				.param("designation", contact.designation(), Types.VARCHAR)
				.param("phone", contact.phone(), Types.VARCHAR)
				.param("email", contact.email(), Types.VARCHAR)
				.param("isPrimary", contact.primary())
				.update();
		}
	}

	/** Keeps the ids of contacts that stay, so whatever refers to a contact still finds it. */
	private void updateContacts(long clientId, List<ClientForm.Contact> contacts) {
		Set<Long> saved = Set.copyOf(jdbc.sql("SELECT id FROM client_contact WHERE client_id = :id")
			.param("id", clientId)
			.query(Long.class)
			.list());
		// Nobody is primary for a moment, so the one-primary index never sees two.
		jdbc.sql("UPDATE client_contact SET is_primary = FALSE WHERE client_id = :id").param("id", clientId).update();
		Set<Long> kept = contacts.stream().map(ClientForm.Contact::id).filter(Objects::nonNull).filter(saved::contains).collect(Collectors.toSet());
		for (long gone : saved.stream().filter(old -> !kept.contains(old)).toList()) {
			jdbc.sql("DELETE FROM client_contact WHERE id = :id").param("id", gone).update();
		}
		List<ClientForm.Contact> added = new ArrayList<>();
		for (ClientForm.Contact contact : contacts) {
			if (!kept.contains(contact.id())) {
				added.add(contact);
				continue;
			}
			jdbc.sql("""
					UPDATE client_contact SET name = :name, designation = :designation, phone = :phone, email = :email,
					    is_primary = :isPrimary
					WHERE id = :id""")
				.param("name", contact.name())
				.param("designation", contact.designation(), Types.VARCHAR)
				.param("phone", contact.phone(), Types.VARCHAR)
				.param("email", contact.email(), Types.VARCHAR)
				.param("isPrimary", contact.primary())
				.param("id", contact.id())
				.update();
		}
		saveContacts(clientId, added);
	}

	/** Locks the client until the transaction ends and returns whether it is active. */
	private boolean lock(long id) {
		return jdbc.sql("SELECT active FROM client WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query(Boolean.class)
			.optional()
			.orElseThrow(ClientService::notFound);
	}

	private static ApiException notFound() {
		return ApiException.notFound("Client not found");
	}
}
