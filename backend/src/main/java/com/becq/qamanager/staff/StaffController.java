package com.becq.qamanager.staff;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.settings.AppModule;
import com.becq.qamanager.settings.PermissionAction;
import com.becq.qamanager.settings.PermissionService;
import com.becq.qamanager.settings.UserAdminService;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Staff Management. Everyone signed in has "My work"; the rest is for Admin and Technical Manager. */
@RestController
@RequestMapping("/api/staff")
class StaffController {

	private final StaffService staff;
	private final WorkService work;
	private final PermissionService permissions;

	StaffController(StaffService staff, WorkService work, PermissionService permissions) {
		this.staff = staff;
		this.work = work;
		this.permissions = permissions;
	}

	@GetMapping("/me")
	Map<String, Object> me(@AuthenticationPrincipal SessionUser me) {
		// The manager tabs need the role and a permission to view Staff Management.
		return Map.of("manager",
				StaffService.isManager(me) && permissions.has(me, AppModule.STAFF, PermissionAction.VIEW));
	}

	@GetMapping("/people")
	List<Map<String, Object>> people(@AuthenticationPrincipal SessionUser me) {
		return staff.list(me);
	}

	@GetMapping("/logins")
	List<Map<String, Object>> logins(@AuthenticationPrincipal SessionUser me, @RequestParam(required = false) Long staffId) {
		return staff.logins(me, staffId);
	}

	/** A new staff member, and optionally a new sign-in for them in the same step. */
	record AddStaff(StaffService.StaffForm staff, UserAdminService.UserForm login) {
	}

	@PostMapping("/people")
	Map<String, Object> addPerson(@RequestBody AddStaff body, @AuthenticationPrincipal SessionUser me) {
		return staff.create(body.staff(), body.login(), me);
	}

	@PutMapping("/people/{id}")
	void updatePerson(@PathVariable long id, @RequestBody StaffService.StaffForm form, @AuthenticationPrincipal SessionUser me) {
		staff.update(id, form, me);
	}

	@GetMapping("/tasks")
	List<Map<String, Object>> tasks(@AuthenticationPrincipal SessionUser me, @RequestParam(required = false) String status,
			@RequestParam(required = false) Long assigneeId) {
		return work.list(me, status, assigneeId);
	}

	@GetMapping("/my-work/count")
	Map<String, Object> myNewWork(@AuthenticationPrincipal SessionUser me) {
		return Map.of("open", work.newWorkCount(me));
	}

	@GetMapping("/my-work")
	Map<String, Object> myWork(@AuthenticationPrincipal SessionUser me) {
		return work.mine(me);
	}

	@PostMapping("/tasks")
	Map<String, Object> addTask(@RequestBody WorkService.TaskForm form, @AuthenticationPrincipal SessionUser me) {
		return work.create(form, me);
	}

	@PutMapping("/tasks/{id}")
	void updateTask(@PathVariable long id, @RequestBody WorkService.TaskForm form, @AuthenticationPrincipal SessionUser me) {
		work.update(id, form, me);
	}

	@DeleteMapping("/tasks/{id}")
	void deleteTask(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		work.delete(id, me);
	}

	@PostMapping("/tasks/{id}/start")
	void start(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		work.start(id, me);
	}

	@PostMapping(path = "/tasks/{id}/complete", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	void complete(@PathVariable long id, @RequestPart(name = "photo", required = false) MultipartFile photo,
			@RequestParam(required = false) String note, @RequestParam(required = false) OffsetDateTime photoTakenAt,
			@AuthenticationPrincipal SessionUser me) {
		work.complete(id, photo, note, photoTakenAt, me);
	}

	record ReopenRequest(String reason) {
	}

	@PostMapping("/tasks/{id}/reopen")
	void reopen(@PathVariable long id, @RequestBody ReopenRequest body, @AuthenticationPrincipal SessionUser me) {
		work.reopen(id, body.reason(), me);
	}

	@GetMapping("/tasks/{id}/history")
	List<Map<String, Object>> history(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		return work.history(id, me);
	}

	@GetMapping("/tasks/{id}/photo")
	ResponseEntity<byte[]> photo(@PathVariable long id, @RequestParam(required = false) Long eventId,
			@AuthenticationPrincipal SessionUser me) {
		return work.photo(id, eventId, me)
			.map(bytes -> ResponseEntity.ok()
				.cacheControl(CacheControl.noStore())
				.contentType(bytes.length > 3 && (bytes[0] & 0xff) == 0x89 ? MediaType.IMAGE_PNG : MediaType.IMAGE_JPEG)
				.header("X-Content-Type-Options", "nosniff")
				.body(bytes))
			.orElseGet(() -> ResponseEntity.notFound().build());
	}

	@GetMapping("/progress")
	Map<String, Object> progress(@AuthenticationPrincipal SessionUser me) {
		return work.progress(me);
	}
}
