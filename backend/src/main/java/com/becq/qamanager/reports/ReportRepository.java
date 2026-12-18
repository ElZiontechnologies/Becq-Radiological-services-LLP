package com.becq.qamanager.reports;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import com.becq.qamanager.reports.calculation.Modality;
import com.becq.qamanager.reports.calculation.Overall;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
class ReportRepository {

	/** One row of the reports list. */
	record Summary(long id, String qaNo, Modality modality, ReportStatus status, String customerName, String serialNo,
			String testDate, Overall overall, String ulr, Integer version, boolean amendment, LocalDate issuedOn,
			LocalDate eloraUploadedOn, String createdByName, Instant updatedAt, String make, String model,
			String engineerName, boolean retest, boolean reviewed) {
	}

	/** A retest of a failed report, for the link between the two. */
	record Retest(long id, String qaNo, String ulr, ReportStatus status) {
	}

	private static final String SELECT_REPORT = """
			SELECT r.*, CAST(timezone('Asia/Kolkata', r.reviewed_at) AS date) AS reviewed_on, o.ulr AS amend_of_ulr, f.ulr AS retest_of_ulr,
			       CASE WHEN v.cancelled_at IS NULL THEN v.engineer_id END AS visit_engineer_id,
			       v.cancelled_at IS NOT NULL AS visit_cancelled
			FROM qa_report r
			LEFT JOIN qa_report o ON o.id = r.amend_of
			LEFT JOIN qa_report f ON f.id = r.retest_of
			LEFT JOIN visit v ON v.id = r.visit_id
			""";

	private static final String FILTER = """
			WHERE r.status IN (:statuses)
			  AND (CAST(:modality AS VARCHAR) IS NULL OR r.modality = :modality)
			  AND (CAST(:pattern AS VARCHAR) IS NULL
			       OR lower(r.qa_no) LIKE :pattern ESCAPE '\\'
			       OR lower(coalesce(r.ulr, '')) LIKE :pattern ESCAPE '\\'
			       OR lower(coalesce(r.customer_name, '')) LIKE :pattern ESCAPE '\\'
			       OR lower(coalesce(r.serial_no, '')) LIKE :pattern ESCAPE '\\')
			""";

	private final JdbcClient jdbc;
	private final JsonMapper mapper;

	ReportRepository(JdbcClient jdbc, JsonMapper mapper) {
		this.jdbc = jdbc;
		this.mapper = mapper;
	}

	Optional<ReportRecord> find(long id) {
		return jdbc.sql(SELECT_REPORT + "WHERE r.id = :id").param("id", id).query(this::map).optional();
	}

	/** Loads the report and locks it until the transaction ends. */
	Optional<ReportRecord> findForUpdate(long id) {
		return jdbc.sql(SELECT_REPORT + "WHERE r.id = :id FOR UPDATE OF r").param("id", id).query(this::map).optional();
	}

	List<Summary> search(Collection<ReportStatus> statuses, Modality modality, String search, int page, int size) {
		return jdbc.sql("""
				SELECT r.id, r.qa_no, r.modality, r.status, r.customer_name, r.serial_no, r.test_date, r.overall,
				       r.ulr, r.version, r.amend_of IS NOT NULL AS amendment, r.issued_on, r.elora_uploaded_on,
				       r.created_by_name, r.updated_at, r.details ->> 'make' AS make, r.details ->> 'model' AS model,
				       r.details ->> 'engineerName' AS engineer_name, r.retest_of IS NOT NULL AS retest,
				       r.status = 'SUBMITTED' AND r.reviewed_at IS NOT NULL AS reviewed
				FROM qa_report r
				""" + FILTER + """
				ORDER BY r.updated_at DESC, r.id DESC
				LIMIT :limit OFFSET :offset""")
			.params(filterParams(statuses, modality, search))
			.param("limit", size)
			.param("offset", (long) page * size)
			.query((rs, n) -> new Summary(rs.getLong("id"), rs.getString("qa_no"),
					Modality.valueOf(rs.getString("modality")), ReportStatus.valueOf(rs.getString("status")),
					rs.getString("customer_name"), rs.getString("serial_no"), rs.getString("test_date"),
					Overall.valueOf(rs.getString("overall")), rs.getString("ulr"), rs.getObject("version", Integer.class),
					rs.getBoolean("amendment"), rs.getObject("issued_on", LocalDate.class),
					rs.getObject("elora_uploaded_on", LocalDate.class), rs.getString("created_by_name"),
					rs.getTimestamp("updated_at").toInstant(), rs.getString("make"), rs.getString("model"),
					rs.getString("engineer_name"), rs.getBoolean("retest"), rs.getBoolean("reviewed")))
			.list();
	}

	long count(Collection<ReportStatus> statuses, Modality modality, String search) {
		return jdbc.sql("SELECT count(*) FROM qa_report r " + FILTER)
			.params(filterParams(statuses, modality, search))
			.query(Long.class)
			.single();
	}

	/** Number of reports per status. */
	Map<ReportStatus, Long> countByStatus() {
		return jdbc.sql("SELECT status, count(*) AS n FROM qa_report GROUP BY status")
			.query((rs, n) -> Map.entry(ReportStatus.valueOf(rs.getString("status")), rs.getLong("n")))
			.list().stream()
			.collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
	}

	/** Number of tests per modality, in total and still being entered. */
	Map<Modality, QaReportService.ModalityCount> countByModality() {
		return jdbc.sql("""
				SELECT modality, count(*) AS total, count(*) FILTER (WHERE status IN ('DRAFT', 'RETURNED')) AS in_progress
				FROM qa_report GROUP BY modality""")
			.query((rs, n) -> new QaReportService.ModalityCount(Modality.valueOf(rs.getString("modality")),
					rs.getLong("total"), rs.getLong("in_progress")))
			.list().stream()
			.collect(Collectors.toMap(QaReportService.ModalityCount::modality, c -> c));
	}

	/**
	 * A machine's current issued reports, latest test first (an amended report counts once: only its current issue
	 * is ISSUED, the issue it replaced is SUPERSEDED).
	 */
	List<ReportRecord> issuedForMachine(long equipmentId, int limit) {
		return jdbc.sql(SELECT_REPORT + """
				WHERE r.equipment_id = :equipmentId AND r.status = 'ISSUED'
				ORDER BY r.details ->> 'testDate' DESC NULLS LAST, r.issued_on DESC, r.id DESC
				LIMIT :limit""")
			.param("equipmentId", equipmentId)
			.param("limit", limit)
			.query(this::map)
			.list();
	}

	boolean hasOpenAmendment(long id) {
		return jdbc.sql("SELECT EXISTS (SELECT 1 FROM qa_report WHERE amend_of = :id AND status IN ('DRAFT', 'SUBMITTED', 'RETURNED'))")
			.param("id", id)
			.query(Boolean.class)
			.single();
	}

	boolean qaNoUsed(String qaNo) {
		return jdbc.sql("SELECT EXISTS (SELECT 1 FROM qa_report WHERE qa_no = :qaNo)")
			.param("qaNo", qaNo)
			.query(Boolean.class)
			.single();
	}

	/** Next number of a running sequence, e.g. QA tests of one year. */
	long nextNumber(String counter) {
		return jdbc.sql("""
				INSERT INTO number_counter (name, value) VALUES (:name, 1)
				ON CONFLICT (name) DO UPDATE SET value = number_counter.value + 1
				RETURNING value""")
			.param("name", counter)
			.query(Long.class)
			.single();
	}

	long insert(String qaNo, Modality modality, ReportDetails details, JsonNode readings, Overall overall,
			Long amendOf, String amendReason, Long equipmentId, Long visitId, Long retestOf, long userId, String userName) {
		return jdbc.sql("""
				INSERT INTO qa_report (qa_no, modality, details, readings, overall, amend_of, amend_reason,
				                       equipment_id, visit_id, retest_of, created_by, created_by_name)
				VALUES (:qaNo, :modality, CAST(:details AS jsonb), CAST(:readings AS jsonb), :overall, :amendOf,
				        :amendReason, :equipmentId, :visitId, :retestOf, :userId, :userName)
				RETURNING id""")
			.param("qaNo", qaNo)
			.param("modality", modality.name())
			.param("details", mapper.writeValueAsString(details))
			.param("readings", mapper.writeValueAsString(readings))
			.param("overall", overall.name())
			.param("amendOf", amendOf, Types.BIGINT)
			.param("amendReason", amendReason, Types.VARCHAR)
			.param("equipmentId", equipmentId, Types.BIGINT)
			.param("visitId", visitId, Types.BIGINT)
			.param("retestOf", retestOf, Types.BIGINT)
			.param("userId", userId)
			.param("userName", userName)
			.query(Long.class)
			.single();
	}

	/** @return false if the report was changed in the meantime (row version or status no longer match) */
	boolean saveDraft(long id, int rowVersion, ReportDetails details, JsonNode readings, Overall overall) {
		return jdbc.sql("""
				UPDATE qa_report SET details = CAST(:details AS jsonb), readings = CAST(:readings AS jsonb),
				    overall = :overall, row_version = row_version + 1, updated_at = now()
				WHERE id = :id AND row_version = :rowVersion AND status IN ('DRAFT', 'RETURNED')""")
			.param("details", mapper.writeValueAsString(details))
			.param("readings", mapper.writeValueAsString(readings))
			.param("overall", overall.name())
			.param("id", id)
			.param("rowVersion", rowVersion)
			.update() == 1;
	}

	/** The front page as it is printed: written when the report is submitted and when it is issued. */
	void saveDetails(long id, ReportDetails details) {
		jdbc.sql("UPDATE qa_report SET details = CAST(:details AS jsonb) WHERE id = :id")
			.param("details", mapper.writeValueAsString(details))
			.param("id", id)
			.update();
	}

	void submit(long id, long userId) {
		jdbc.sql("""
				UPDATE qa_report SET status = 'SUBMITTED', review_note = NULL, submitted_at = now(), submitted_by = :userId,
				    reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL,
				    row_version = row_version + 1, updated_at = now()
				WHERE id = :id""")
			.param("userId", userId)
			.param("id", id)
			.update();
	}

	void returnToEngineer(long id, String note) {
		jdbc.sql("""
				UPDATE qa_report SET status = 'RETURNED', review_note = :note,
				    reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL,
				    row_version = row_version + 1, updated_at = now()
				WHERE id = :id""")
			.param("note", note)
			.param("id", id)
			.update();
	}

	/** The technical review passed: the report waits for the signature. */
	void pass(long id, long userId, String userName) {
		jdbc.sql("""
				UPDATE qa_report SET reviewed_by = :userId, reviewed_by_name = :userName, reviewed_at = now(),
				    row_version = row_version + 1, updated_at = now()
				WHERE id = :id""")
			.param("userId", userId)
			.param("userName", userName)
			.param("id", id)
			.update();
	}

	void issue(long id, String ulr, int version, LocalDate issuedOn, Overall overall, JsonNode evaluation,
			ReportSettings settings, long userId, String userName) {
		jdbc.sql("""
				UPDATE qa_report SET status = 'ISSUED', ulr = :ulr, version = :version, issued_on = :issuedOn,
				    overall = :overall, evaluation = CAST(:evaluation AS jsonb),
				    issued_settings = CAST(:settings AS jsonb), authorised_by = :userId, authorised_by_name = :userName,
				    review_note = NULL, row_version = row_version + 1, updated_at = now()
				WHERE id = :id""")
			.param("ulr", ulr)
			.param("version", version)
			.param("issuedOn", issuedOn)
			.param("overall", overall.name())
			.param("evaluation", mapper.writeValueAsString(evaluation))
			.param("settings", mapper.writeValueAsString(settings))
			.param("userId", userId)
			.param("userName", userName)
			.param("id", id)
			.update();
	}

	void supersede(long id) {
		jdbc.sql("UPDATE qa_report SET status = 'SUPERSEDED', row_version = row_version + 1, updated_at = now() WHERE id = :id")
			.param("id", id)
			.update();
	}

	void setEloraUploaded(long id, LocalDate uploadedOn) {
		jdbc.sql("UPDATE qa_report SET elora_uploaded_on = :date, row_version = row_version + 1, updated_at = now() WHERE id = :id")
			.param("date", uploadedOn, Types.DATE)
			.param("id", id)
			.update();
	}

	/** The report stays, with its number; it is only no longer to be issued. */
	void withdraw(long id, String reason, String userName) {
		jdbc.sql("""
				UPDATE qa_report SET status = 'WITHDRAWN', withdrawn_reason = :reason, withdrawn_at = now(),
				    withdrawn_by_name = :userName, row_version = row_version + 1, updated_at = now()
				WHERE id = :id""")
			.param("reason", reason)
			.param("userName", userName)
			.param("id", id)
			.update();
	}

	/**
	 * The test already started for a machine on a visit and not yet issued or withdrawn. Holds the machine until the
	 * caller's transaction ends, so two people starting it at once get the same report.
	 */
	Optional<Long> openTest(long visitId, long equipmentId) {
		jdbc.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('qa-test:' || :equipmentId))) AS locked")
			.param("equipmentId", equipmentId).query(Integer.class).single();
		return jdbc.sql("""
				SELECT id FROM qa_report
				WHERE visit_id = :visitId AND equipment_id = :equipmentId AND amend_of IS NULL
				  AND status IN ('DRAFT', 'SUBMITTED', 'RETURNED')
				ORDER BY id DESC LIMIT 1""")
			.param("visitId", visitId)
			.param("equipmentId", equipmentId)
			.query(Long.class)
			.optional();
	}

	/** The machine's current issued report (latest test) when it failed: a new test of the machine is its retest. */
	Optional<Long> failedIssue(long equipmentId) {
		return jdbc.sql("""
				SELECT id FROM (
				    SELECT id, overall FROM qa_report
				    WHERE equipment_id = :equipmentId AND status = 'ISSUED'
				    ORDER BY details ->> 'testDate' DESC NULLS LAST, issued_on DESC, id DESC
				    LIMIT 1) latest
				WHERE overall = 'FAIL'""")
			.param("equipmentId", equipmentId)
			.query(Long.class)
			.optional();
	}

	/** The retests of a failed report, under any version of its ULR, first one first. */
	List<Retest> retestsOf(String ulr) {
		return jdbc.sql("""
				SELECT r.id, r.qa_no, r.ulr, r.status FROM qa_report r
				WHERE r.retest_of IN (SELECT id FROM qa_report WHERE ulr = :ulr) AND r.amend_of IS NULL
				ORDER BY r.id""")
			.param("ulr", ulr)
			.query((rs, n) -> new Retest(rs.getLong("id"), rs.getString("qa_no"), rs.getString("ulr"),
					ReportStatus.valueOf(rs.getString("status"))))
			.list();
	}

	private static Map<String, Object> filterParams(Collection<ReportStatus> statuses, Modality modality, String search) {
		String pattern = search == null || search.isBlank() ? null
				: "%" + search.trim().toLowerCase().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
		var params = new java.util.HashMap<String, Object>();
		params.put("statuses", statuses.stream().map(Enum::name).toList());
		params.put("modality", modality == null ? null : modality.name());
		params.put("pattern", pattern);
		return params;
	}

	private ReportRecord map(ResultSet rs, int rowNum) throws SQLException {
		return new ReportRecord(
				rs.getLong("id"), rs.getString("qa_no"), Modality.valueOf(rs.getString("modality")),
				ReportStatus.valueOf(rs.getString("status")),
				mapper.readValue(rs.getString("details"), ReportDetails.class),
				json(rs.getString("readings")), rs.getString("review_note"),
				rs.getObject("amend_of", Long.class), rs.getString("amend_of_ulr"), rs.getString("amend_reason"),
				rs.getString("ulr"), rs.getObject("version", Integer.class),
				rs.getObject("issued_on", LocalDate.class), json(rs.getString("evaluation")),
				json(rs.getString("issued_settings")), rs.getString("authorised_by_name"),
				rs.getObject("elora_uploaded_on", LocalDate.class), rs.getObject("created_by", Long.class),
				rs.getString("created_by_name"), rs.getTimestamp("created_at").toInstant(),
				rs.getTimestamp("updated_at").toInstant(), rs.getInt("row_version"),
				rs.getObject("equipment_id", Long.class), rs.getObject("visit_id", Long.class),
				rs.getObject("visit_engineer_id", Long.class), rs.getBoolean("visit_cancelled"),
				rs.getObject("submitted_by", Long.class), rs.getObject("retest_of", Long.class),
				rs.getString("retest_of_ulr"), rs.getString("withdrawn_reason"), rs.getString("withdrawn_by_name"),
				rs.getString("reviewed_by_name"), rs.getObject("reviewed_on", LocalDate.class));
	}

	private JsonNode json(String value) {
		return value == null ? null : mapper.readTree(value);
	}
}
