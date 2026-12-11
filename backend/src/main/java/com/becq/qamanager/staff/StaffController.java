package com.becq.qamanager.staff;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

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

	StaffController(StaffService staff, WorkService work) {
		this.staff = staff;
		this.work = work;
	}

	@GetMapping("/me")
	Map<String, Object> me(@AuthenticationPrincipal SessionUser me) {
		return Map.of("manager", StaffService.isManager(me));
	}

	@GetMapping("/people")
	List<Map<String, Object>> people(@AuthenticationPrincipal SessionUser me) {
		return staff.list(me);
	}

	@GetMapping("/logins")
	List<Map<String, Object>> logins(@AuthenticationPrincipal SessionUser me, @RequestParam(required = false) Long staffId) {
		return staff.logins(me, staffId);
	}

	@PostMapping("/people")
	Map<String, Object> addPerson(@RequestBody StaffService.StaffForm form, @AuthenticationPrincipal SessionUser me) {
		return staff.create(form, me);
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

	@GetMapping("/tasks/{id}/photo")
	ResponseEntity<byte[]> photo(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		return work.photo(id, me)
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
