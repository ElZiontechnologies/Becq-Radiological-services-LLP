package com.becq.qamanager.crm.equipment;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Paging;
import com.becq.qamanager.crm.common.QaDates;
import com.becq.qamanager.crm.common.Settings;
import com.becq.qamanager.crm.common.SharedSql;
import com.becq.qamanager.crm.service.ServiceRequestService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The machine register and what is due for QA. Due status is worked out on every request and never stored. */
@Service
public class EquipmentService {

	private static final int MAX_ROWS = 500;

	/** The skyline shows today and the next 364 days. */
	private static final int SKYLINE_LAST_DAY = 364;
	private static final Set<String> MODALITIES = Set.of("FIXED_RADIOGRAPHY", "MOBILE_PORTABLE_RADIOGRAPHY", "C_ARM",
			"CATH_LAB", "MAMMOGRAPHY", "IOPA", "OPG", "CBCT", "BMD");
	private static final Set<String> AERB = Set.of("REGISTRATION", "LICENCE", "APPLIED", "NOT_YET_APPLIED");
	private static final Set<String> WORKING = Set.of("IN_SERVICE", "UNDER_REPAIR");
	private static final Set<String> BUCKETS = Set.of("OVERDUE", "DUE_SOON", "NO_QA", "FAILED");
	private static final BigDecimal MIN_RATING = new BigDecimal("0.01");
	private static final BigDecimal MAX_RATING = new BigDecimal("99999.99");
	/** No diagnostic X-ray tube goes past this; the same ceiling as a kVp reading in a report. */
	private static final BigDecimal MAX_KVP = BigDecimal.valueOf(200);

	/**
	 * The machine's open request (only items still to be done count), its QA request first, and every open service of it as "QA_TEST=BRS/26/RN/0001,…".
	 */
	private static final String OPEN_REQUEST_SQL = """
			CROSS JOIN LATERAL (
			    SELECT (array_agg(r.id ORDER BY (i.service_type = 'QA_TEST') DESC, r.id))[1] AS id,
			           (array_agg(r.request_no ORDER BY (i.service_type = 'QA_TEST') DESC, r.id))[1] AS request_no,
			           string_agg(i.service_type || '=' || r.request_no, ',') AS services
			    FROM service_request_item i
			    JOIN service_request r ON r.id = i.request_id
			    WHERE i.equipment_id = e.id AND r.status IN
			""" + SharedSql.OPEN_STATUSES + " AND " + SharedSql.UNFINISHED_ITEM + """
			) o
			""";

	private static final String ROW_SQL = """
			SELECT e.id, e.client_id AS "clientId", c.name AS "clientName", c.client_code AS "clientCode",
			       c.city AS "clientCity", c.address AS "clientAddress", c.district AS "clientDistrict",
			       c.state AS "clientState", c.pin AS "clientPin", c.rso_name AS "rsoName", c.phone AS "clientPhone",
			       c.email AS "clientEmail", c.elora_institute_id AS "eloraInstituteId", e.modality, e.make, e.model,
			       e.serial_no AS "serialNo",
			       e.aerb_equipment_id AS "aerbEquipmentId", e.aerb_status AS "aerbStatus",
			       e.licence_reg_no AS "licenceRegNo", e.room, e.last_qa_date AS "lastQaDate",
			       e.next_due_date AS "nextDueDate", e.status,
			""" + DueCalculator.COLUMNS_SQL + """
			       o.id AS "openRequestId", o.request_no AS "openRequest", o.services AS "openServices",
			       count(*) OVER () AS total
			FROM equipment e
			JOIN client c ON c.id = e.client_id
			""" + OPEN_REQUEST_SQL;

	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final Settings settings;
	private final QaDates dates;
	private final ClientService clients;
	private final ServiceRequestService requests;

	public EquipmentService(JdbcClient jdbc, CrmAudit audit, Settings settings, QaDates dates, ClientService clients,
			ServiceRequestService requests) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.settings = settings;
		this.dates = dates;
		this.clients = clients;
		this.requests = requests;
	}

	/* ---------- Reading ---------- */

	public Map<String, Object> list(Long clientId, String modality, String status, String q, Integer page) {
		return list(clientId, null, modality, status, q, page);
	}

	/** @param folder a Client Dashboard folder (client type) code: only machines of clients in that folder */
	public Map<String, Object> list(Long clientId, String folder, String modality, String status, String q, Integer page) {
		String serial = q == null || q.isBlank() ? null : Checks.normSerial(q);
		return page(jdbc.sql(ROW_SQL + """
				WHERE (CAST(:clientId AS bigint) IS NULL OR e.client_id = :clientId) AND
				""" + REGISTER_FILTER_SQL + """
				ORDER BY c.client_code, (e.status = 'DECOMMISSIONED'), (e.next_due_date IS NOT NULL), e.next_due_date, e.id
				LIMIT :limit OFFSET :offset""")
			.param("clientId", clientId, Types.BIGINT)
			.param("folder", Checks.blankToNull(folder), Types.VARCHAR)
			.param("modality", Checks.blankToNull(modality), Types.VARCHAR)
			.param("status", Checks.blankToNull(status), Types.VARCHAR)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("serial", Checks.like(serial), Types.VARCHAR), page);
	}

	/** The filters of the register, for machines (e) of a client (c); the folder is the client's type. */
	private static final String REGISTER_FILTER_SQL = """
			(CAST(:folder AS text) IS NULL OR c.type = :folder)
			  AND (CAST(:modality AS text) IS NULL OR e.modality = :modality)
			  AND (CAST(:status AS text) IS NULL OR e.status = :status)
			  AND (CAST(:q AS text) IS NULL OR c.name_norm LIKE :q OR lower(e.make) LIKE :q OR lower(e.model) LIKE :q
			       OR lower(e.serial_norm) LIKE :serial OR lower(e.aerb_equipment_id) LIKE :q)
			""";

	/**
	 * The register as cards: one per hospital in client ID order, each with its machines that match the filters, in the
	 * same order as the table. A page holds up to 50 hospitals.
	 */
	public Map<String, Object> cards(String modality, String status, String q, Integer page) {
		return cards(null, modality, status, q, page);
	}

	public Map<String, Object> cards(String folder, String modality, String status, String q, Integer page) {
		String serial = q == null || q.isBlank() ? null : Checks.normSerial(q);
		Map<String, Object> result = Paging.of(page, MAX_ROWS).run(p -> jdbc.sql("""
				SELECT c.id, c.client_code AS "clientCode", c.name, c.city, c.state, c.active, count(*) OVER () AS total
				FROM client c
				WHERE EXISTS (SELECT 1 FROM equipment e WHERE e.client_id = c.id AND
				""" + REGISTER_FILTER_SQL + """
				)
				ORDER BY c.client_code, c.id
				LIMIT :limit OFFSET :offset""")
			.param("folder", Checks.blankToNull(folder), Types.VARCHAR)
			.param("modality", Checks.blankToNull(modality), Types.VARCHAR)
			.param("status", Checks.blankToNull(status), Types.VARCHAR)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("serial", Checks.like(serial), Types.VARCHAR)
			.param("limit", p.limit())
			.param("offset", p.offset())
			.query(JsonRow.MAPPER)
			.list());
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> hospitals = (List<Map<String, Object>>) result.get("items");
		if (hospitals.isEmpty()) {
			return result;
		}
		Map<Object, List<Map<String, Object>>> byClient = new LinkedHashMap<>();
		hospitals.forEach(h -> {
			List<Map<String, Object>> machines = new ArrayList<>();
			h.put("machines", machines);
			byClient.put(h.get("id"), machines);
		});
		dates.bind(jdbc.sql(ROW_SQL + "WHERE e.client_id IN (:ids) AND " + REGISTER_FILTER_SQL + """
				ORDER BY (e.status = 'DECOMMISSIONED'), (e.next_due_date IS NOT NULL), e.next_due_date, e.id"""))
			.param("ids", List.copyOf(byClient.keySet()))
			.param("folder", Checks.blankToNull(folder), Types.VARCHAR)
			.param("modality", Checks.blankToNull(modality), Types.VARCHAR)
			.param("status", Checks.blankToNull(status), Types.VARCHAR)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("serial", Checks.like(serial), Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list()
			.forEach(m -> {
				m.remove("total");
				byClient.get(m.get("clientId")).add(m);
			});
		return result;
	}

	/** Machines of inactive clients are left out: BECQ no longer visits them. */
	public Map<String, Object> due(String rawBucket, String modality, String rawMonth, LocalDate day, Integer page) {
		String bucket = Checks.blankToNull(rawBucket);
		if (bucket != null && !BUCKETS.contains(bucket)) {
			throw ApiException.invalid("bucket", "Choose overdue, due soon, no QA or failed");
		}
		YearMonth month = month(rawMonth);
		Checks.date(day, "day", "Day");
		return page(jdbc.sql(ROW_SQL + "WHERE " + SharedSql.VISITED + """
				  AND (CAST(:modality AS text) IS NULL OR e.modality = :modality)
				  AND (CAST(:bucket AS text) IS NULL OR (CAST(:bucket AS text) = 'FAILED') =
				""" + SharedSql.FAILED + """
				  )
				  AND CASE WHEN CAST(:bucket AS text) = 'OVERDUE' THEN e.next_due_date < :today
				           WHEN CAST(:bucket AS text) = 'DUE_SOON' THEN e.next_due_date BETWEEN :today AND :soon
				           WHEN CAST(:bucket AS text) = 'NO_QA' THEN e.next_due_date IS NULL
				           WHEN CAST(:bucket AS text) = 'FAILED' THEN TRUE
				           WHEN CAST(:day AS date) IS NOT NULL THEN e.next_due_date = :day
				           WHEN CAST(:monthStart AS date) IS NOT NULL THEN TRUE
				           ELSE e.next_due_date IS NULL OR e.next_due_date <= :soon OR
				""" + SharedSql.FAILED + """
				           END
				  AND (CAST(:monthStart AS date) IS NULL
				       OR (e.next_due_date BETWEEN :monthStart AND :monthEnd AND e.next_due_date >= :today))
				ORDER BY (e.next_due_date IS NOT NULL), e.next_due_date, e.id
				LIMIT :limit OFFSET :offset""")
			.param("bucket", bucket, Types.VARCHAR)
			.param("modality", Checks.blankToNull(modality), Types.VARCHAR)
			.param("day", day, Types.DATE)
			.param("monthStart", month == null ? null : month.atDay(1), Types.DATE)
			.param("monthEnd", month == null ? null : month.atEndOfMonth(), Types.DATE), page);
	}

	/** This month and the next 11. Overdue machines are counted apart, so the first month starts today. */
	public Map<String, Object> dueMonths(String rawModality) {
		String modality = Checks.blankToNull(rawModality);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("months", dates.bind(jdbc.sql("""
				SELECT to_char(m.month, 'YYYY-MM') AS "month", count(d.id) AS "count"
				FROM generate_series(CAST(:start AS timestamp), CAST(:start AS timestamp) + INTERVAL '11 months',
				                     INTERVAL '1 month') AS m (month)
				LEFT JOIN (SELECT e.id, e.next_due_date
				           FROM equipment e
				           JOIN client c ON c.id = e.client_id
				           WHERE e.next_due_date >= :today AND (CAST(:modality AS text) IS NULL OR e.modality = :modality) AND
				""" + SharedSql.VISITED + """
				          ) d
				  ON d.next_due_date >= m.month::date AND d.next_due_date < (m.month + INTERVAL '1 month')::date
				GROUP BY m.month
				ORDER BY m.month"""))
			.param("start", dates.today().withDayOfMonth(1))
			.param("modality", modality, Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list());
		result.putAll(dates.bind(jdbc.sql("""
				SELECT
				""" + SharedSql.DUE_COUNTS + """
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE (CAST(:modality AS text) IS NULL OR e.modality = :modality) AND
				""" + SharedSql.VISITED))
			.param("modality", modality, Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.single());
		return result;
	}

	/** Machines due per day from today for a year, with their clients; days with nothing due are left out. */
	public Map<String, Object> dueByDay(String rawModality) {
		String modality = Checks.blankToNull(rawModality);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("today", dates.today().toString());
		result.put("days", dates.bind(jdbc.sql("""
				SELECT e.next_due_date AS "date", count(*) AS "count",
				       string_agg(DISTINCT c.name, '|' ORDER BY c.name) AS "clients"
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE e.next_due_date BETWEEN :today AND :lastDay
				  AND (CAST(:modality AS text) IS NULL OR e.modality = :modality) AND
				""" + SharedSql.VISITED + """
				GROUP BY e.next_due_date
				ORDER BY e.next_due_date"""))
			.param("lastDay", dates.today().plusDays(SKYLINE_LAST_DAY))
			.param("modality", modality, Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list());
		Map<String, Object> counts = dates.bind(jdbc.sql("""
				SELECT
				""" + SharedSql.DUE_COUNTS + """
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE (CAST(:modality AS text) IS NULL OR e.modality = :modality) AND
				""" + SharedSql.VISITED))
			.param("modality", modality, Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.single();
		result.put("overdue", counts.get("overdue"));
		result.put("noQa", counts.get("noQa"));
		return result;
	}

	/** Clients where one visit can cover two or more machines. */
	public List<Map<String, Object>> bundles(int days, Long clientId) {
		List<Map<String, Object>> rows = dates.bind(jdbc.sql(ROW_SQL + "WHERE " + SharedSql.VISITED + """
				  AND o.id IS NULL AND e.status = 'IN_SERVICE'
				  AND (CAST(:clientId AS bigint) IS NULL OR e.client_id = :clientId)
				  AND (e.next_due_date IS NULL OR e.next_due_date <= :until)
				ORDER BY c.name_norm, e.client_id, (e.next_due_date IS NOT NULL), e.next_due_date
				LIMIT 2000"""))
			.param("clientId", clientId, Types.BIGINT)
			.param("until", dates.today().plusDays(Math.max(0, Math.min(days, 730))))
			.query(JsonRow.MAPPER)
			.list();
		Map<Object, Map<String, Object>> byClient = new LinkedHashMap<>();
		for (Map<String, Object> row : rows) {
			row.remove("total");
			Map<String, Object> bundle = byClient.computeIfAbsent(row.get("clientId"), id -> {
				Map<String, Object> created = new LinkedHashMap<>();
				created.put("clientId", id);
				created.put("clientName", row.get("clientName"));
				created.put("clientCity", row.get("clientCity"));
				created.put("machines", new ArrayList<Map<String, Object>>());
				return created;
			});
			machinesOf(bundle).add(row);
		}
		return byClient.values().stream().filter(bundle -> machinesOf(bundle).size() >= 2).toList();
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> machinesOf(Map<String, Object> bundle) {
		return (List<Map<String, Object>>) bundle.get("machines");
	}

	public Map<String, Object> get(long id) {
		return dates.bind(jdbc.sql("""
				SELECT e.id, e.client_id AS "clientId", c.name AS "clientName", c.client_code AS "clientCode",
				       c.city AS "clientCity", c.active AS "clientActive", c.elora_institute_id AS "eloraInstituteId",
				       e.site_id AS "siteId", s.name AS "siteName", e.modality, e.make, e.model, e.serial_no AS "serialNo",
				       e.aerb_equipment_id AS "aerbEquipmentId", e.aerb_status AS "aerbStatus",
				       e.licence_reg_no AS "licenceRegNo", e.tube_serial AS "tubeSerial", e.max_kvp AS "maxKvp",
				       e.max_ma AS "maxMa", e.max_mas AS "maxMas", e.rated_continuous_ma AS "ratedContinuousMa", e.room,
				       e.installation_date AS "installationDate", e.last_qa_date AS "lastQaDate",
				       e.qa_frequency_months AS "qaFrequencyMonths", e.next_due_date AS "nextDueDate", e.status,
				       e.decommissioned_on AS "decommissionedOn", e.decommission_reason AS "decommissionReason",
				""" + DueCalculator.COLUMNS_SQL + """
				       o.id AS "openRequestId", o.request_no AS "openRequest"
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				LEFT JOIN client_site s ON s.id = e.site_id
				""" + OPEN_REQUEST_SQL + """
				WHERE e.id = :id"""))
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(EquipmentService::notFound);
	}

	public Map<String, Object> history(long id) {
		get(id);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("tests", jdbc.sql("""
				SELECT r.id AS "requestId", r.request_no AS "requestNo", r.status AS "requestStatus",
				       r.request_date AS "requestDate", r.visit_date AS "visitDate", r.visit_engineer AS "engineer",
				       i.service_type AS "serviceType", i.item_status AS "itemStatus", i.ulr_no AS "ulrNo",
				       i.report_date AS "reportDate", i.not_tested_reason AS "notTestedReason"
				FROM service_request_item i
				JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id = :id AND i.item_status IN ('REPORT_ISSUED', 'NOT_TESTED')
				ORDER BY COALESCE(i.report_date, r.request_date) DESC, i.id DESC
				LIMIT 200""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		result.put("tubes", jdbc.sql("""
				SELECT t.old_tube_serial AS "oldTubeSerial", t.new_tube_serial AS "newTubeSerial",
				       t.changed_on AS "changedOn", u.full_name AS "changedBy"
				FROM equipment_tube_history t
				LEFT JOIN app_user u ON u.id = t.changed_by
				WHERE t.equipment_id = :id
				ORDER BY t.id DESC""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		return result;
	}

	/* ---------- Writing ---------- */

	@Transactional
	public long create(EquipmentForm raw, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		if (raw.clientId() == null) {
			throw ApiException.invalid("clientId", "Choose a client");
		}
		Valid form = validate(raw, raw.clientId());
		clients.requireActive(raw.clientId());
		past(raw.lastQaDate(), "lastQaDate", "Last QA date");
		installedBeforeQa(form.installed(), raw.lastQaDate());
		refuseDuplicate(form, 0);
		long id = bind(jdbc.sql("""
				INSERT INTO equipment (client_id, site_id, modality, make, model, serial_no, serial_norm, aerb_equipment_id,
				                       aerb_status, licence_reg_no, tube_serial, max_kvp, max_ma, max_mas,
				                       rated_continuous_ma, room, installation_date, last_qa_date, qa_frequency_months,
				                       next_due_date, status, created_by, updated_by)
				VALUES (:clientId, :siteId, :modality, :make, :model, :serial, :serialNorm, :aerbId,
				        :aerbStatus, :licence, :tube, :maxKvp, :maxMa, :maxMas,
				        :ratedMa, :room, :installed, :lastQa, :frequency,
				        :nextDue, :status, :userId, :userId)
				RETURNING id"""), form, raw.lastQaDate(), user)
			.param("clientId", raw.clientId())
			.query(Long.class)
			.single();
		audit.record(user, "CREATE", CrmAudit.EQUIPMENT, id,
				Map.of("serialNo", form.serial(), "modality", form.modality()));
		return id;
	}

	/** Keeps the stored client and last QA date: history belongs to the client, and only a QA result moves the date. */
	@Transactional
	public void update(long id, EquipmentForm raw, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		Stored stored = lock(id);
		if (stored.decommissioned()) {
			throw ApiException.conflict(null, "This machine is decommissioned. Put it back in service first");
		}
		if (raw.clientId() != null && raw.clientId() != stored.clientId()) {
			throw ApiException.invalid("clientId", "A machine can't be moved to another client here");
		}
		Valid form = validate(raw, stored.clientId());
		installedBeforeQa(form.installed(), stored.lastQaDate());
		refuseDuplicate(form, id);
		bind(jdbc.sql("""
				UPDATE equipment SET site_id = :siteId, modality = :modality, make = :make, model = :model,
				    serial_no = :serial, serial_norm = :serialNorm, aerb_equipment_id = :aerbId,
				    aerb_status = :aerbStatus, licence_reg_no = :licence, tube_serial = :tube, max_kvp = :maxKvp,
				    max_ma = :maxMa, max_mas = :maxMas, rated_continuous_ma = :ratedMa, room = :room,
				    installation_date = :installed, last_qa_date = :lastQa, qa_frequency_months = :frequency,
				    next_due_date = :nextDue, status = :status, updated_by = :userId, updated_at = now()
				WHERE id = :id"""), form, stored.lastQaDate(), user)
			.param("id", id)
			.update();
		if (!Objects.equals(stored.tubeSerial(), form.tube())) {
			jdbc.sql("""
					INSERT INTO equipment_tube_history (equipment_id, old_tube_serial, new_tube_serial, changed_on, changed_by)
					VALUES (:id, :oldTube, :newTube, :changedOn, :userId)""")
				.param("id", id)
				.param("oldTube", stored.tubeSerial(), Types.VARCHAR)
				.param("newTube", form.tube(), Types.VARCHAR)
				.param("changedOn", dates.today())
				.param("userId", user.id())
				.update();
		}
		audit.record(user, "UPDATE", CrmAudit.EQUIPMENT, id, Map.of("serialNo", form.serial()));
	}

	@Transactional
	public void decommission(long id, String rawReason, LocalDate date, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		String reason = Checks.reason(rawReason, 5, 300);
		if (past(date, "date", "Date") == null) {
			throw ApiException.invalid("date", "Date is required");
		}
		if (lock(id).decommissioned()) {
			throw ApiException.conflict(null, "This machine is already decommissioned");
		}
		jdbc.sql("""
				UPDATE equipment SET status = 'DECOMMISSIONED', decommissioned_on = :date, decommission_reason = :reason,
				    updated_by = :userId, updated_at = now()
				WHERE id = :id""")
			.param("date", date)
			.param("reason", reason)
			.param("userId", user.id())
			.param("id", id)
			.update();
		audit.record(user, "DECOMMISSION", CrmAudit.EQUIPMENT, id, Map.of("reason", reason, "date", date.toString()));
		requests.closeItemsOfDecommissionedMachine(id, reason, user);
	}

	@Transactional
	public void recommission(long id, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		if (!lock(id).decommissioned()) {
			throw ApiException.conflict(null, "This machine is already in service");
		}
		jdbc.sql("""
				UPDATE equipment SET status = 'IN_SERVICE', decommissioned_on = NULL, decommission_reason = NULL,
				    updated_by = :userId, updated_at = now()
				WHERE id = :id""")
			.param("userId", user.id())
			.param("id", id)
			.update();
		audit.record(user, "RECOMMISSION", CrmAudit.EQUIPMENT, id, Map.of());
	}

	/**
	 * Deletes a machine added by mistake. The person types its exact serial number. A machine that has been in a
	 * request, has a tube change or is named on the hospital's timeline is never deleted, so no history is lost: it is
	 * decommissioned instead. The audit log keeps what was deleted.
	 */
	@Transactional
	public Map<String, Object> delete(long id, String typedSerial, SessionUser user) {
		Access.require(user, Access.EQUIPMENT_EDIT);
		Map<String, Object> machine = jdbc.sql("SELECT serial_no, modality, client_id FROM equipment WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(EquipmentService::notFound);
		String serial = (String) machine.get("serial_no");
		if (typedSerial == null || !typedSerial.strip().equals(serial)) {
			throw ApiException.invalid("confirm", "Type the serial number exactly as shown to delete it");
		}
		long requests = count("SELECT count(*) FROM service_request_item WHERE equipment_id = :id", id);
		long history = count("SELECT count(*) FROM equipment_tube_history WHERE equipment_id = :id", id)
				+ count("SELECT count(*) FROM client_activity WHERE equipment_id = :id", id);
		if (requests > 0 || history > 0) {
			throw ApiException.conflict("confirm", serial + (requests > 0 ? " has been in " + requests + (requests == 1 ? " request" : " requests")
					: " has history on record") + ", so it can't be deleted. Decommission it instead");
		}
		jdbc.sql("DELETE FROM equipment WHERE id = :id").param("id", id).update();
		audit.record(user, "DELETE", CrmAudit.EQUIPMENT, id,
				Map.of("serialNo", serial, "modality", machine.get("modality"), "clientId", machine.get("client_id")));
		return Map.of("id", id, "deleted", true);
	}

	private long count(String sql, long id) {
		return jdbc.sql(sql).param("id", id).query(Long.class).single();
	}

	/**
	 * Called by QA & Reports when a report is authorised, inside its own transaction. The caller checks who may
	 * authorise. PASS moves the due date; FAIL is only recorded.
	 */
	@Transactional
	public void applyQaResult(long equipmentId, LocalDate testDate, String overallResult, SessionUser user) {
		applyQaResult(equipmentId, testDate, overallResult, user, settings.qaFrequencyMonths());
	}

	/** As above, with the months the approved SRF chose for this machine instead of Settings' QA frequency. */
	@Transactional
	public void applyQaResult(long equipmentId, LocalDate testDate, String overallResult, SessionUser user, int months) {
		if (past(testDate, "testDate", "Test date") == null) {
			throw ApiException.invalid("testDate", "Test date is required");
		}
		if (!"PASS".equals(overallResult) && !"FAIL".equals(overallResult)) {
			throw ApiException.invalid("overallResult", "The overall result must be PASS or FAIL");
		}
		Stored stored = lock(equipmentId);
		// BECQ to confirm: should a failed QA also move the due date? If yes, make this true.
		boolean movesDueDate = "PASS".equals(overallResult);
		// Reports can be authorised out of order; an older test must not pull the due date back.
		boolean newest = stored.lastQaDate() == null || testDate.isAfter(stored.lastQaDate());
		if (movesDueDate && newest) {
			jdbc.sql("""
					UPDATE equipment SET last_qa_date = :testDate, next_due_date = :nextDue, qa_frequency_months = :months,
					    updated_by = :userId, updated_at = now()
					WHERE id = :id""")
				.param("testDate", testDate)
				// The due period is the SRF's frequency for this test; without one, Settings' "Periodic QA frequency".
				.param("nextDue", DueCalculator.nextDue(testDate, months))
				.param("months", months)
				.param("userId", user.id())
				.param("id", equipmentId)
				.update();
		}
		audit.record(user, "QA_RESULT", CrmAudit.EQUIPMENT, equipmentId,
				Map.of("result", overallResult, "testDate", testDate.toString()));
	}

	/**
	 * For QaReportHook: an amended report replaces the test date and result of an issued one. When the machine's last
	 * QA date came from the replaced report, it becomes the newest passed test now on record (the amended one
	 * included), even if that is earlier; otherwise this is {@link #applyQaResult}.
	 */
	@Transactional
	public void correctQaResult(long equipmentId, LocalDate replacedTestDate, LocalDate testDate, String overallResult,
			SessionUser user) {
		correctQaResult(equipmentId, replacedTestDate, testDate, overallResult, user, settings.qaFrequencyMonths());
	}

	/** As above, with the months the approved SRF chose for this machine instead of Settings' QA frequency. */
	@Transactional
	public void correctQaResult(long equipmentId, LocalDate replacedTestDate, LocalDate testDate, String overallResult,
			SessionUser user, int months) {
		Stored stored = lock(equipmentId);
		if (replacedTestDate == null || !replacedTestDate.equals(stored.lastQaDate())) {
			applyQaResult(equipmentId, testDate, overallResult, user, months);
			return;
		}
		if (past(testDate, "testDate", "Test date") == null) {
			throw ApiException.invalid("testDate", "Test date is required");
		}
		if (!"PASS".equals(overallResult) && !"FAIL".equals(overallResult)) {
			throw ApiException.invalid("overallResult", "The overall result must be PASS or FAIL");
		}
		LocalDate newest = jdbc.sql("""
				SELECT max(test_date) FROM service_request_item
				WHERE equipment_id = :id AND service_type = 'QA_TEST' AND item_status = 'REPORT_ISSUED'
				  AND qa_result = 'PASS'""")
			.param("id", equipmentId)
			.query(LocalDate.class)
			.optional()
			.orElse(null);
		if ("PASS".equals(overallResult) && (newest == null || testDate.isAfter(newest))) {
			newest = testDate;
		}
		jdbc.sql("""
				UPDATE equipment SET last_qa_date = :lastQa, next_due_date = :nextDue, qa_frequency_months = :months,
				    updated_by = :userId, updated_at = now()
				WHERE id = :id""")
			.param("lastQa", newest, java.sql.Types.DATE)
			.param("nextDue", newest == null ? null : DueCalculator.nextDue(newest, months), java.sql.Types.DATE)
			.param("months", months)
			.param("userId", user.id())
			.param("id", equipmentId)
			.update();
		audit.record(user, "QA_RESULT", CrmAudit.EQUIPMENT, equipmentId,
				Map.of("result", overallResult, "testDate", testDate.toString(), "replaces", replacedTestDate.toString()));
	}

	/** Settings' "Periodic QA frequency (months)": every next due date is worked out with it. */
	public int qaFrequencyMonths() {
		return settings.qaFrequencyMonths();
	}

	/* ---------- Rules ---------- */

	private record Valid(Long siteId, String modality, String make, String model, String serial, String serialNorm,
			String aerbId, String aerbStatus, String licence, String tube, BigDecimal maxKvp, BigDecimal maxMa,
			BigDecimal maxMas, BigDecimal ratedMa, String room, LocalDate installed, int frequency, String status) {
	}

	private record Stored(long clientId, String tubeSerial, LocalDate lastQaDate, int frequency, boolean decommissioned) {
	}

	private Valid validate(EquipmentForm form, long clientId) {
		String modality = Checks.oneOf(MODALITIES, form.modality(), "modality", "Modality");
		String serial = Checks.collapseSpaces(Checks.required(form.serialNo(), 60, "serialNo", "Serial number"));
		String serialNorm = Checks.normSerial(serial);
		if (serialNorm.isEmpty()) {
			throw ApiException.invalid("serialNo", "Serial number needs letters or digits");
		}
		String aerbStatus = form.aerbStatus() == null ? "NOT_YET_APPLIED"
				: Checks.oneOf(AERB, form.aerbStatus(), "aerbStatus", "AERB status");
		String licence = Checks.text(form.licenceRegNo(), 60, "licenceRegNo", "Licence / registration number");
		if (licence == null && (aerbStatus.equals("REGISTRATION") || aerbStatus.equals("LICENCE"))) {
			throw ApiException.invalid("licenceRegNo", "Licence / registration number is required for this AERB status");
		}
		// Every machine follows Settings' "Periodic QA frequency"; a frequency sent with the form is not used.
		int frequency = settings.qaFrequencyMonths();
		past(form.installationDate(), "installationDate", "Installation date");
		String status = form.status() == null ? "IN_SERVICE" : Checks.oneOf(WORKING, form.status(), "status", "Status");
		if (form.siteId() != null) {
			jdbc.sql("SELECT id FROM client_site WHERE id = :id AND client_id = :clientId")
				.param("id", form.siteId())
				.param("clientId", clientId)
				.query(Long.class)
				.optional()
				.orElseThrow(() -> ApiException.invalid("siteId", "This site belongs to another client"));
		}
		return new Valid(form.siteId(), modality, Checks.text(form.make(), 80, "make", "Make"),
				Checks.text(form.model(), 80, "model", "Model"), serial, serialNorm,
				Checks.text(form.aerbEquipmentId(), 60, "aerbEquipmentId", "AERB equipment ID"), aerbStatus, licence,
				Checks.text(form.tubeSerial(), 60, "tubeSerial", "Tube serial"), rating(form.maxKvp(), MAX_KVP, "maxKvp", "Max kVp"),
				rating(form.maxMa(), MAX_RATING, "maxMa", "Max mA"), rating(form.maxMas(), MAX_RATING, "maxMas", "Max mAs"),
				rating(form.ratedContinuousMa(), MAX_RATING, "ratedContinuousMa", "Rated continuous mA"),
				Checks.text(form.room(), 80, "room", "Room"), form.installationDate(), frequency, status);
	}

	private static void installedBeforeQa(LocalDate installed, LocalDate lastQa) {
		if (installed != null && lastQa != null && installed.isAfter(lastQa)) {
			throw ApiException.invalid("installationDate", "Installation date can't be after the last QA date");
		}
	}

	private static BigDecimal rating(BigDecimal value, BigDecimal max, String field, String label) {
		if (value != null && (value.compareTo(MIN_RATING) < 0 || value.compareTo(max) > 0)) {
			throw ApiException.invalid(field, label + " must be between 0.01 and " + max.toPlainString());
		}
		return value;
	}

	private void refuseDuplicate(Valid form, long ownId) {
		List<String> owners = jdbc.sql("""
				SELECT c.name
				FROM equipment e
				JOIN client c ON c.id = e.client_id
				WHERE e.serial_norm = :serialNorm AND e.modality = :modality AND e.id <> :ownId""")
			.param("serialNorm", form.serialNorm())
			.param("modality", form.modality())
			.param("ownId", ownId)
			.query(String.class)
			.list();
		if (!owners.isEmpty()) {
			throw ApiException.conflict("serialNo",
					"This serial number is already registered for this modality (" + owners.getFirst() + ")");
		}
	}

	/* ---------- Helpers ---------- */

	private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql, Valid form, LocalDate lastQa,
			SessionUser user) {
		return sql.param("siteId", form.siteId(), Types.BIGINT)
			.param("modality", form.modality())
			.param("make", form.make(), Types.VARCHAR)
			.param("model", form.model(), Types.VARCHAR)
			.param("serial", form.serial())
			.param("serialNorm", form.serialNorm())
			.param("aerbId", form.aerbId(), Types.VARCHAR)
			.param("aerbStatus", form.aerbStatus())
			.param("licence", form.licence(), Types.VARCHAR)
			.param("tube", form.tube(), Types.VARCHAR)
			.param("maxKvp", form.maxKvp(), Types.NUMERIC)
			.param("maxMa", form.maxMa(), Types.NUMERIC)
			.param("maxMas", form.maxMas(), Types.NUMERIC)
			.param("ratedMa", form.ratedMa(), Types.NUMERIC)
			.param("room", form.room(), Types.VARCHAR)
			.param("installed", form.installed(), Types.DATE)
			.param("lastQa", lastQa, Types.DATE)
			.param("frequency", form.frequency())
			.param("nextDue", DueCalculator.nextDue(lastQa, form.frequency()), Types.DATE)
			.param("status", form.status())
			.param("userId", user.id());
	}

	private Map<String, Object> page(JdbcClient.StatementSpec sql, Integer page) {
		return Paging.of(page, MAX_ROWS)
			.run(p -> dates.bind(sql).param("limit", p.limit()).param("offset", p.offset()).query(JsonRow.MAPPER).list());
	}

	private static YearMonth month(String text) {
		if (text == null || text.isBlank()) {
			return null;
		}
		try {
			return YearMonth.parse(text);
		}
		catch (DateTimeParseException ex) {
			throw ApiException.invalid("month", "Month must look like 2026-12");
		}
	}

	/** A date that has happened; null when none was given. */
	private LocalDate past(LocalDate value, String field, String label) {
		if (Checks.date(value, field, label) != null && value.isAfter(dates.today())) {
			throw ApiException.invalid(field, label + " can't be in the future");
		}
		return value;
	}

	/** Locks the machine until the transaction ends. */
	private Stored lock(long id) {
		return jdbc.sql("""
				SELECT client_id, tube_serial, last_qa_date, qa_frequency_months, status
				FROM equipment
				WHERE id = :id
				FOR UPDATE""")
			.param("id", id)
			.query((rs, n) -> new Stored(rs.getLong("client_id"), rs.getString("tube_serial"),
					rs.getObject("last_qa_date", LocalDate.class), rs.getInt("qa_frequency_months"),
					"DECOMMISSIONED".equals(rs.getString("status"))))
			.optional()
			.orElseThrow(EquipmentService::notFound);
	}

	private static ApiException notFound() {
		return ApiException.notFound("Machine not found");
	}
}
