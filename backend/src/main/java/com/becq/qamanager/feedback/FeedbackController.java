package com.becq.qamanager.feedback;

import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Client Feedback: the Google Form's responses sheet, shown as a table. */
@RestController
@RequestMapping("/api/feedback")
class FeedbackController {

	private final FeedbackService feedback;

	FeedbackController(FeedbackService feedback) {
		this.feedback = feedback;
	}

	@GetMapping
	Map<String, Object> responses(@AuthenticationPrincipal SessionUser me, @RequestParam(defaultValue = "false") boolean fresh) {
		return feedback.responses(me, fresh);
	}

	record LinkForm(String link) {
	}

	@GetMapping("/link")
	Map<String, Object> link(@AuthenticationPrincipal SessionUser me) {
		return feedback.savedLink(me);
	}

	@PutMapping("/link")
	Map<String, Object> saveLink(@RequestBody LinkForm form, @AuthenticationPrincipal SessionUser me) {
		return feedback.saveLink(form.link(), me);
	}
}
