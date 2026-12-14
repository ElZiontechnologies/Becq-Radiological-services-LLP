package com.becq.qamanager.messaging;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** QA reminders by WhatsApp and mail, from the ULR register and the Scheduler's renewal list. */
@RestController
@RequestMapping("/api/reminders")
class ReminderController {

	private final ReminderService reminders;

	ReminderController(ReminderService reminders) {
		this.reminders = reminders;
	}

	@GetMapping("/status")
	Map<String, Object> status(@AuthenticationPrincipal SessionUser me) {
		return reminders.status(me);
	}

	@GetMapping("/templates")
	Map<String, Object> templates(@RequestParam String module, @AuthenticationPrincipal SessionUser me) {
		return reminders.templates(module, me);
	}

	@PostMapping("/templates")
	Map<String, Object> addTemplate(@RequestBody ReminderService.TemplateForm form, @AuthenticationPrincipal SessionUser me) {
		return reminders.saveTemplate(null, form, me);
	}

	@PutMapping("/templates/{id}")
	Map<String, Object> saveTemplate(@PathVariable long id, @RequestBody ReminderService.TemplateForm form,
			@AuthenticationPrincipal SessionUser me) {
		return reminders.saveTemplate(id, form, me);
	}

	record PreviewRequest(String module, long equipmentId, String channel, Long templateId) {
	}

	@PostMapping("/preview")
	Map<String, Object> preview(@RequestBody PreviewRequest body, @AuthenticationPrincipal SessionUser me) {
		return reminders.preview(body.module(), body.equipmentId(), body.channel(), body.templateId(), me);
	}

	@PostMapping("/send")
	Map<String, Object> send(@RequestBody ReminderService.SendRequest body, @AuthenticationPrincipal SessionUser me) {
		return reminders.send(body, me);
	}

	@GetMapping("/batches/{id}")
	Map<String, Object> batch(@PathVariable UUID id, @AuthenticationPrincipal SessionUser me) {
		return reminders.batch(id, me);
	}

	@PostMapping("/batches/{id}/retry")
	Map<String, Object> retry(@PathVariable UUID id, @AuthenticationPrincipal SessionUser me) {
		return reminders.retry(id, me);
	}

	@GetMapping("/last")
	Map<Long, Map<String, Object>> last(@RequestParam List<Long> equipmentIds, @AuthenticationPrincipal SessionUser me) {
		return reminders.last(equipmentIds.stream().limit(500).toList(), me);
	}

	record TestRequest(String channel, String to) {
	}

	@PostMapping("/test")
	void test(@RequestBody TestRequest body, @AuthenticationPrincipal SessionUser me) {
		reminders.test(body.channel(), body.to(), me);
	}
}
