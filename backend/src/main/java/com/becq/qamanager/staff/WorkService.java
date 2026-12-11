package com.becq.qamanager.staff;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.files.FileStorageService;
import com.becq.qamanager.compliance.files.StoredFile;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.settings.ActivityLog;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Work given to staff. Managers assign it; the assignee starts it and completes it with a photo. The completion time
 * is the server's clock, so it can be trusted; the phone's own photo time is kept beside it.
 */
@Service
public class WorkService {

	static final Set<String> TYPES = Set.of("QA_VISIT", "RETEST", "REPORT", "ELORA_UPLOAD", "CALIBRATION",
			"CLIENT_FOLLOW_UP", "OTHER");
	static final Set<String> PRIORITIES = Set.of("NORMAL", "HIGH", "URGENT");
	private static final String PHOTO_OWNER = "work_task";

	public record TaskForm(String title, String type, String priority, Long clientId, Long requestId, Long assigneeId,
			LocalDate dueDate, String notes) {
	}

	private static final String SELECT = """
			SELECT t.id, t.title, t.type, t.priority, t.client_id AS "clientId", c.name AS "clientName",
			       t.request_id AS "requestId", r.request_no AS "requestNo", t.assignee_id AS "assigneeId",
			       s.name AS "assigneeName", t.due_date AS "dueDate", t.status, t.notes, t.started_at AS "startedAt",
			       t.completed_at AS "completedAt", t.photo_taken_at AS "photoTakenAt", t.completion_note AS "completionNote",
			       t.completion_photo_id IS NOT NULL AS "hasPhoto", t.created_at AS "createdAt",
			       (t.status <> 'DONE' AND t.due_date < CURRENT_DATE) AS overdue
			FROM work_task t
			JOIN staff s ON s.id = t.assignee_id
			LEFT JOIN client c ON c.id = t.client_id
			LEFT JOIN service_request r ON r.id = t.request_id
			""";

	private final JdbcClient jdbc;
	private final StaffService staff;
	private final FileStorageService files;
	private final ActivityLog activity;

	public WorkService(JdbcClient jdbc, StaffService staff, FileStorageService files, ActivityLog activity) {
		this.jdbc = jdbc;
		this.staff = staff;
		this.files = files;
		this.activity = activity;
	}

	/** All work, for managers. */
	public List<Map<String, Object>> list(SessionUser me, String status, Long assigneeId) {
		StaffService.requireManager(me);
		return jdbc.sql(SELECT + """
				WHERE (CAST(:status AS text) IS NULL OR t.status = :status)
				  AND (CAST(:assignee AS bigint) IS NULL OR t.assignee_id = :assignee)
				ORDER BY (t.status = 'DONE'), t.due_date NULLS LAST, t.id DESC LIMIT 500""")
			.param("status", status)
			.param("assignee", assigneeId)
			.query(JsonRow.MAPPER)
			.list();
	}

	/** The signed-in user's own work. Empty when their sign-in is not linked to a staff record. */
	public Map<String, Object> mine(SessionUser me) {
		Long staffId = staff.staffIdOf(me);
		if (staffId == null) {
			return Map.of("linked", false, "items", List.of());
		}
		List<Map<String, Object>> items = jdbc.sql(SELECT + """
				WHERE t.assignee_id = :staff AND (t.status <> 'DONE' OR t.completed_at > now() - INTERVAL '30 days')
				ORDER BY (t.status = 'DONE'), t.due_date NULLS LAST, t.id DESC""")
			.param("staff", staffId)
			.query(JsonRow.MAPPER)
			.list();
		return Map.of("linked", true, "items", items);
	}

	@Transactional
	public Map<String, Object> create(TaskForm f, SessionUser me) {
		StaffService.requireManager(me);
		long id = bind(jdbc.sql("""
				INSERT INTO work_task (title, type, priority, client_id, request_id, assignee_id, due_date, notes, created_by)
				VALUES (:title, :type, :priority, :clientId, :requestId, :assigneeId, :dueDate, :notes, :me) RETURNING id"""), f)
			.param("me", me.id())
			.query(Long.class)
			.single();
		activity.record(me, "Assigned \"" + f.title().trim() + "\" to " + assigneeName(f.assigneeId()));
		return Map.of("id", id);
	}

	@Transactional
	public void update(long id, TaskForm f, SessionUser me) {
		StaffService.requireManager(me);
		task(id);
		int changed = bind(jdbc.sql("""
				UPDATE work_task SET title = :title, type = :type, priority = :priority, client_id = :clientId,
				       request_id = :requestId, assignee_id = :assigneeId, due_date = :dueDate, notes = :notes,
				       updated_at = now()
				WHERE id = :id AND status <> 'DONE'"""), f).param("id", id).update();
		if (changed == 0) {
			throw ApiException.conflict(null, "Completed work can't be changed");
		}
		activity.record(me, "Updated work \"" + f.title().trim() + "\"");
	}

	@Transactional
	public void delete(long id, SessionUser me) {
		StaffService.requireManager(me);
		Map<String, Object> t = task(id);
		if ("DONE".equals(t.get("status"))) {
			throw ApiException.conflict(null, "Completed work is kept as a record and can't be deleted");
		}
		jdbc.sql("DELETE FROM work_task WHERE id = :id").param("id", id).update();
		activity.record(me, "Deleted work \"" + t.get("title") + "\"");
	}

	@Transactional
	public void start(long id, SessionUser me) {
		requireAssignee(id, me);
		int changed = jdbc.sql("UPDATE work_task SET status = 'IN_PROGRESS', started_at = now(), updated_at = now() WHERE id = :id AND status = 'OPEN'")
			.param("id", id)
			.update();
		if (changed == 0) {
			throw ApiException.conflict(null, "This work has already been started or completed");
		}
	}

	/** Marks the work done with its photo. Only the person it is assigned to can complete it. */
	@Transactional
	public void complete(long id, MultipartFile photo, String note, OffsetDateTime photoTakenAt, SessionUser me) {
		Map<String, Object> t = requireAssignee(id, me);
		if ("DONE".equals(t.get("status"))) {
			throw ApiException.conflict(null, "This work is already completed");
		}
		if (photo == null || photo.isEmpty()) {
			throw ApiException.invalid("photo", "Take or choose a photo of the completed work");
		}
		StoredFile stored = files.store(photo, PHOTO_OWNER, me);
		if (!stored.contentType().startsWith("image/")) {
			throw ApiException.invalid("photo", "The proof must be a photo (JPEG or PNG)");
		}
		// A phone clock far in the future is ignored rather than shown as fact.
		OffsetDateTime taken = photoTakenAt != null && photoTakenAt.isBefore(OffsetDateTime.now().plusMinutes(10)) ? photoTakenAt : null;
		jdbc.sql("""
				UPDATE work_task SET status = 'DONE', completed_at = now(), completion_photo_id = :photo,
				       photo_taken_at = :taken, completion_note = :note,
				       started_at = COALESCE(started_at, now()), updated_at = now()
				WHERE id = :id""")
			.param("photo", stored.id())
			.param("taken", taken)
			.param("note", StaffService.text(note, 1000, "note"))
			.param("id", id)
			.update();
		activity.record(me, "Completed work \"" + t.get("title") + "\" with a photo");
	}

	/** The completion photo, for managers and for the person who took it. */
	public Optional<byte[]> photo(long id, SessionUser me) {
		Map<String, Object> t = jdbc.sql("SELECT t.completion_photo_id AS photo, s.user_id AS owner FROM work_task t JOIN staff s ON s.id = t.assignee_id WHERE t.id = :id")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Work not found"));
		boolean own = t.get("owner") != null && ((Number) t.get("owner")).longValue() == me.id();
		if (!own && !StaffService.isManager(me)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "You can only see your own photos", null);
		}
		return t.get("photo") == null ? Optional.empty() : files.content(((Number) t.get("photo")).longValue());
	}

	/** Per staff member: open, in progress, done in 30 days, overdue and on-time share; and the latest completions. */
	public Map<String, Object> progress(SessionUser me) {
		StaffService.requireManager(me);
		List<Map<String, Object>> people = jdbc.sql("""
				SELECT s.id, s.name, s.designation,
				       count(*) FILTER (WHERE t.status = 'OPEN') AS open,
				       count(*) FILTER (WHERE t.status = 'IN_PROGRESS') AS "inProgress",
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.completed_at > now() - INTERVAL '30 days') AS "doneRecently",
				       count(*) FILTER (WHERE t.status <> 'DONE' AND t.due_date < CURRENT_DATE) AS overdue,
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.due_date IS NOT NULL) AS "doneWithDue",
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.due_date IS NOT NULL
				                        AND (t.completed_at AT TIME ZONE 'Asia/Kolkata')::date <= t.due_date) AS "onTime"
				FROM staff s LEFT JOIN work_task t ON t.assignee_id = s.id
				WHERE s.active
				GROUP BY s.id ORDER BY s.name""")
			.query(JsonRow.MAPPER)
			.list();
		List<Map<String, Object>> recent = jdbc.sql(SELECT + "WHERE t.status = 'DONE' ORDER BY t.completed_at DESC LIMIT 30")
			.query(JsonRow.MAPPER)
			.list();
		return Map.of("people", people, "recent", recent);
	}

	private Map<String, Object> requireAssignee(long id, SessionUser me) {
		Map<String, Object> t = task(id);
		Long mine = staff.staffIdOf(me);
		if (mine == null || mine != ((Number) t.get("assigneeId")).longValue()) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only the person this work is assigned to can do this", null);
		}
		return t;
	}

	private Map<String, Object> task(long id) {
		return jdbc.sql("SELECT id, title, status, assignee_id AS \"assigneeId\" FROM work_task WHERE id = :id")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Work not found"));
	}

	private String assigneeName(Long staffId) {
		return jdbc.sql("SELECT name FROM staff WHERE id = :id").param("id", staffId).query(String.class).optional().orElse("staff");
	}

	private JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql, TaskForm f) {
		String title = StaffService.text(f.title(), 200, "title");
		if (title.isEmpty()) {
			throw ApiException.invalid("title", "Describe the work to be done");
		}
		String type = f.type() == null ? "OTHER" : f.type();
		if (!TYPES.contains(type)) {
			throw ApiException.invalid("type", "Choose a type");
		}
		String priority = f.priority() == null ? "NORMAL" : f.priority();
		if (!PRIORITIES.contains(priority)) {
			throw ApiException.invalid("priority", "Choose a priority");
		}
		if (f.assigneeId() == null || jdbc.sql("SELECT EXISTS (SELECT 1 FROM staff WHERE id = :id AND active)")
			.param("id", f.assigneeId()).query(Boolean.class).single() == Boolean.FALSE) {
			throw ApiException.invalid("assigneeId", "Choose an active staff member");
		}
		return sql.param("title", title)
			.param("type", type)
			.param("priority", priority)
			.param("clientId", f.clientId())
			.param("requestId", f.requestId())
			.param("assigneeId", f.assigneeId())
			.param("dueDate", f.dueDate())
			.param("notes", StaffService.text(f.notes(), 2000, "notes"));
	}
}
