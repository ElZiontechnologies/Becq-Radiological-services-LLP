package com.becq.qamanager.staff;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.files.FileStorageService;
import com.becq.qamanager.compliance.files.StoredFile;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;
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
	/**
	 * A visit task (made by the Scheduler) whose visit or service request was called off before the work was done. It
	 * is left out of every list and count, and can't be started or completed. Needs the task as "t".
	 */
	private static final String CALLED_OFF = " (t.visit_id IS NOT NULL AND t.status <> 'DONE' AND EXISTS ("
			+ "SELECT 1 FROM visit cv JOIN service_request cr ON cr.id = cv.request_id"
			+ " WHERE cv.id = t.visit_id AND (cv.cancelled_at IS NOT NULL OR cr.status = 'CANCELLED'))) ";

	public record TaskForm(String title, String type, String priority, Long clientId, Long requestId, Long assigneeId,
			LocalDate dueDate, String notes) {
	}

	private static final String SELECT = """
			SELECT t.id, t.title, t.type, t.priority, t.client_id AS "clientId", c.name AS "clientName",
			       t.request_id AS "requestId", r.request_no AS "requestNo", t.assignee_id AS "assigneeId",
			       s.name AS "assigneeName", t.due_date AS "dueDate", t.status, t.notes, t.started_at AS "startedAt",
			       t.completed_at AS "completedAt", t.photo_taken_at AS "photoTakenAt", t.completion_note AS "completionNote",
			       t.completion_photo_id IS NOT NULL AS "hasPhoto", t.created_at AS "createdAt",
			       t.reopen_reason AS "reopenReason", t.reopen_count AS "reopenCount",
			       (t.status <> 'DONE' AND t.due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS overdue
			FROM work_task t
			JOIN staff s ON s.id = t.assignee_id
			LEFT JOIN client c ON c.id = t.client_id
			LEFT JOIN service_request r ON r.id = t.request_id
			""";

	private final JdbcClient jdbc;
	private final StaffService staff;
	private final FileStorageService files;
	private final ActivityLog activity;
	private final Today today;

	public WorkService(JdbcClient jdbc, StaffService staff, FileStorageService files, ActivityLog activity, Today today) {
		this.jdbc = jdbc;
		this.staff = staff;
		this.files = files;
		this.activity = activity;
		this.today = today;
	}

	/** All work, for managers. */
	public List<Map<String, Object>> list(SessionUser me, String status, Long assigneeId) {
		StaffService.requireManager(me);
		return jdbc.sql(SELECT + "WHERE NOT" + CALLED_OFF + """
				  AND (CAST(:status AS text) IS NULL OR t.status = :status)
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
			return Map.of("linked", false, "items", List.of(), "visits", visits(me));
		}
		List<Map<String, Object>> items = jdbc.sql(SELECT + "WHERE NOT" + CALLED_OFF + """
				  AND t.assignee_id = :staff AND (t.status <> 'DONE' OR t.completed_at > now() - INTERVAL '30 days')
				ORDER BY (t.status = 'DONE'), t.due_date NULLS LAST, t.id DESC""")
			.param("staff", staffId)
			.query(JsonRow.MAPPER)
			.list();
		return Map.of("linked", true, "items", items, "visits", visits(me));
	}

	/** Visits the Scheduler has given this user, from yesterday on and not cancelled. */
	private List<Map<String, Object>> visits(SessionUser me) {
		return jdbc.sql("""
				SELECT v.id, v.visit_date AS "visitDate", r.id AS "requestId", r.request_no AS "requestNo", r.status,
				       c.name AS "clientName", c.city
				FROM visit v JOIN service_request r ON r.id = v.request_id JOIN client c ON c.id = r.client_id
				WHERE v.engineer_id = :me AND v.cancelled_at IS NULL AND r.status <> 'CANCELLED'
				  AND v.visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 1
				ORDER BY v.visit_date, r.request_no LIMIT 50""")
			.param("me", me.id())
			.query(JsonRow.MAPPER)
			.list();
	}

	/** Work assigned to the signed-in user and not started yet: the number shown beside Staff Management. */
	public long newWorkCount(SessionUser me) {
		return jdbc.sql("SELECT count(*) FROM work_task t JOIN staff s ON s.id = t.assignee_id WHERE s.user_id = :me AND t.status = 'OPEN'"
				+ " AND NOT" + CALLED_OFF)
			.param("me", me.id())
			.query(Long.class)
			.single();
	}

	@Transactional
	public Map<String, Object> create(TaskForm f, SessionUser me) {
		StaffService.requireManager(me);
		refusePast(f.dueDate());
		long id = bind(jdbc.sql("""
				INSERT INTO work_task (title, type, priority, client_id, request_id, assignee_id, due_date, notes, created_by)
				VALUES (:title, :type, :priority, :clientId, :requestId, :assigneeId, :dueDate, :notes, :me) RETURNING id"""), f)
			.param("me", me.id())
			.query(Long.class)
			.single();
		event(id, "ASSIGNED", "", null, null, me);
		activity.record(me, "Assigned \"" + f.title().trim() + "\" to " + assigneeName(f.assigneeId()));
		return Map.of("id", id);
	}

	@Transactional
	public void update(long id, TaskForm f, SessionUser me) {
		StaffService.requireManager(me);
		Map<String, Object> t = task(id);
		if (t.get("visitId") != null && (!Objects.equals(f.assigneeId(), longOf(t.get("assigneeId")))
				|| !Objects.equals(f.dueDate() == null ? null : f.dueDate().toString(), t.get("dueDate")))) {
			throw ApiException.conflict(null,
					"This work comes from a Scheduler visit. Change its engineer or date in the Scheduler");
		}
		if (f.dueDate() != null && !f.dueDate().toString().equals(t.get("dueDate"))) {
			refusePast(f.dueDate());
		}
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
		// The Scheduler keeps a link to its visit's task; the task goes when the visit is cancelled there.
		if (t.get("visitId") != null) {
			throw ApiException.conflict(null, "This work comes from a Scheduler visit. Cancel the visit in the Scheduler");
		}
		jdbc.sql("DELETE FROM work_task WHERE id = :id").param("id", id).update();
		activity.record(me, "Deleted work \"" + t.get("title") + "\"");
	}

	@Transactional
	public void start(long id, SessionUser me) {
		requireLive(requireAssignee(id, me));
		int changed = jdbc.sql("UPDATE work_task SET status = 'IN_PROGRESS', started_at = now(), updated_at = now() WHERE id = :id AND status = 'OPEN'")
			.param("id", id)
			.update();
		if (changed == 0) {
			throw ApiException.conflict(null, "This work has already been started or completed");
		}
		event(id, "STARTED", "", null, null, me);
	}

	/** Marks the work done with its photo. Only the person it is assigned to can complete it. */
	@Transactional
	public void complete(long id, MultipartFile photo, String note, OffsetDateTime photoTakenAt, SessionUser me) {
		Map<String, Object> t = requireAssignee(id, me);
		if ("DONE".equals(t.get("status"))) {
			throw ApiException.conflict(null, "This work is already completed");
		}
		requireLive(t);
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
				       photo_taken_at = :taken, completion_note = :note, reopen_reason = '',
				       started_at = COALESCE(started_at, now()), updated_at = now()
				WHERE id = :id""")
			.param("photo", stored.id())
			.param("taken", taken)
			.param("note", StaffService.text(note, 1000, "note"))
			.param("id", id)
			.update();
		event(id, "COMPLETED", StaffService.text(note, 1000, "note"), stored.id(), taken, me);
		activity.record(me, "Completed work \"" + t.get("title") + "\" with a photo");
	}

	/**
	 * Sends completed work back to the assignee, for example when the photo is wrong or unclear. The earlier photo
	 * stays in the work's history.
	 */
	@Transactional
	public void reopen(long id, String reason, SessionUser me) {
		StaffService.requireManager(me);
		Map<String, Object> t = task(id);
		String why = StaffService.text(reason, 500, "reason");
		if (why.isEmpty()) {
			throw ApiException.invalid("reason", "Say why the work is being sent back");
		}
		int changed = jdbc.sql("""
				UPDATE work_task SET status = 'IN_PROGRESS', completed_at = NULL, completion_photo_id = NULL,
				       photo_taken_at = NULL, completion_note = '', reopen_reason = :why, reopen_count = reopen_count + 1,
				       updated_at = now()
				WHERE id = :id AND status = 'DONE'""")
			.param("why", why)
			.param("id", id)
			.update();
		if (changed == 0) {
			throw ApiException.conflict(null, "Only completed work can be sent back");
		}
		event(id, "REOPENED", why, null, null, me);
		activity.record(me, "Sent back work \"" + t.get("title") + "\": " + why);
	}

	/** Every step of the work, oldest first, for managers and the assignee. */
	public List<Map<String, Object>> history(long id, SessionUser me) {
		requireViewer(id, me);
		return jdbc.sql("""
				SELECT id, kind, note, photo_id IS NOT NULL AS "hasPhoto", photo_taken_at AS "photoTakenAt",
				       user_name AS "userName", created_at AS "at"
				FROM work_task_event WHERE task_id = :id ORDER BY created_at, id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list();
	}

	private void event(long taskId, String kind, String note, Long photoId, OffsetDateTime photoTakenAt, SessionUser me) {
		jdbc.sql("""
				INSERT INTO work_task_event (task_id, kind, note, photo_id, photo_taken_at, user_id, user_name)
				VALUES (:task, :kind, :note, :photo, :taken, :user, :name)""")
			.param("task", taskId)
			.param("kind", kind)
			.param("note", note)
			.param("photo", photoId)
			.param("taken", photoTakenAt)
			.param("user", me.id())
			.param("name", me.name())
			.update();
	}

	/**
	 * A photo of the work, for managers and the assignee: the current completion photo, or with {@code eventId} the
	 * photo of an earlier completion that was sent back.
	 */
	public Optional<byte[]> photo(long id, Long eventId, SessionUser me) {
		requireViewer(id, me);
		Optional<Long> photoId = eventId == null
				? jdbc.sql("SELECT completion_photo_id FROM work_task WHERE id = :id").param("id", id).query(Long.class).optional()
				: jdbc.sql("SELECT photo_id FROM work_task_event WHERE id = :event AND task_id = :id")
					.param("event", eventId).param("id", id).query(Long.class).optional();
		return photoId.flatMap(files::content);
	}

	private void requireViewer(long id, SessionUser me) {
		Long owner = jdbc.sql("SELECT s.user_id FROM work_task t JOIN staff s ON s.id = t.assignee_id WHERE t.id = :id")
			.param("id", id)
			.query(Long.class)
			.optional()
			.orElse(null);
		if (!(owner != null && owner == me.id()) && !StaffService.isManager(me)) {
			if (!jdbc.sql("SELECT EXISTS (SELECT 1 FROM work_task WHERE id = :id)").param("id", id).query(Boolean.class).single()) {
				throw ApiException.notFound("Work not found");
			}
			throw new ApiException(HttpStatus.FORBIDDEN, "You can only see your own work", null);
		}
	}

	/** Per staff member: open, in progress, done in 30 days, overdue and on-time share; and the latest completions. */
	public Map<String, Object> progress(SessionUser me) {
		StaffService.requireManager(me);
		List<Map<String, Object>> people = jdbc.sql("""
				SELECT s.id, s.name, s.designation,
				       count(*) FILTER (WHERE t.status = 'OPEN') AS open,
				       count(*) FILTER (WHERE t.status = 'IN_PROGRESS') AS "inProgress",
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.completed_at > now() - INTERVAL '30 days') AS "doneRecently",
				       count(*) FILTER (WHERE t.status <> 'DONE' AND t.due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS overdue,
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.due_date IS NOT NULL) AS "doneWithDue",
				       count(*) FILTER (WHERE t.status = 'DONE' AND t.due_date IS NOT NULL
				                        AND (t.completed_at AT TIME ZONE 'Asia/Kolkata')::date <= t.due_date) AS "onTime"
				FROM staff s LEFT JOIN work_task t ON t.assignee_id = s.id AND NOT""" + CALLED_OFF + """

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

	private static void requireLive(Map<String, Object> task) {
		if (Boolean.TRUE.equals(task.get("calledOff"))) {
			throw ApiException.conflict(null, "This visit was cancelled, so there is no work to do");
		}
	}

	private static Long longOf(Object value) {
		return value == null ? null : ((Number) value).longValue();
	}

	private Map<String, Object> task(long id) {
		return jdbc.sql("SELECT t.id, t.title, t.status, t.assignee_id AS \"assigneeId\", t.visit_id AS \"visitId\","
				+ " t.due_date AS \"dueDate\"," + CALLED_OFF + "AS \"calledOff\" FROM work_task t WHERE t.id = :id")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Work not found"));
	}

	private String assigneeName(Long staffId) {
		return jdbc.sql("SELECT name FROM staff WHERE id = :id").param("id", staffId).query(String.class).optional().orElse("staff");
	}

	/** New work, or a new due date, is for today or later; work that is already late keeps its date. */
	private void refusePast(LocalDate dueDate) {
		if (Checks.date(dueDate, "dueDate", "Due date") != null && dueDate.isBefore(today.date())) {
			throw ApiException.invalid("dueDate", "Due date can't be in the past");
		}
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
		// Only the assignee can complete work, so it must go to someone who can sign in.
		if (!jdbc.sql("SELECT EXISTS (SELECT 1 FROM staff s JOIN app_user u ON u.id = s.user_id WHERE s.id = :id AND u.active)")
			.param("id", f.assigneeId()).query(Boolean.class).single()) {
			throw ApiException.invalid("assigneeId", "This staff member has no active sign-in, so they could not complete the work. Link a sign-in under Staff first.");
		}
		if (f.requestId() != null) {
			Long requestClient = jdbc.sql("SELECT client_id FROM service_request WHERE id = :id").param("id", f.requestId())
				.query(Long.class).optional().orElseThrow(() -> ApiException.invalid("requestId", "Service request not found"));
			if (f.clientId() != null && !f.clientId().equals(requestClient)) {
				throw ApiException.invalid("requestId", "This service request belongs to another client");
			}
		}
		return sql.param("title", title)
			.param("type", type)
			.param("priority", priority)
			.param("clientId", f.clientId())
			.param("requestId", f.requestId())
			.param("assigneeId", f.assigneeId())
			.param("dueDate", Checks.date(f.dueDate(), "dueDate", "Due date"))
			.param("notes", StaffService.text(f.notes(), 2000, "notes"));
	}
}
