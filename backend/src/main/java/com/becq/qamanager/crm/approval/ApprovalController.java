package com.becq.qamanager.crm.approval;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/approvals")
public class ApprovalController {

	private final ApprovalService approvals;

	public ApprovalController(ApprovalService approvals) {
		this.approvals = approvals;
	}

	/** open=true: the cards waiting; open=false: the decisions made. */
	@GetMapping
	public Map<String, Object> list(@RequestParam(defaultValue = "true") boolean open, @RequestParam(required = false) String kind,
			@AuthenticationPrincipal SessionUser user) {
		return approvals.list(open, kind, user);
	}

	@GetMapping("/count")
	public Map<String, Object> count(@AuthenticationPrincipal SessionUser user) {
		return Map.of("pending", approvals.pendingCount(user));
	}

	record Decide(List<Long> ids, String decision, String choice) {
	}

	/** Decides one card or a group the same way; each card on its own, so one that fails leaves the others decided. */
	@PostMapping("/decide")
	public Map<String, Object> decide(@RequestBody Decide body, @AuthenticationPrincipal SessionUser user) {
		ApprovalService.requireAdmin(user);
		if (body.ids() == null || body.ids().isEmpty()) {
			throw ApiException.invalid("ids", "Choose at least one card");
		}
		int done = 0;
		List<Map<String, Object>> failed = new ArrayList<>();
		for (Long id : body.ids()) {
			try {
				approvals.decide(id, body.decision(), body.choice(), user);
				done++;
			}
			catch (ApiException ex) {
				Map<String, Object> f = new LinkedHashMap<>();
				f.put("id", id);
				f.put("error", ex.getMessage());
				failed.add(f);
			}
		}
		return Map.of("done", done, "failed", failed);
	}

	@PostMapping("/{id}/undo")
	public void undo(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		approvals.undo(id, user);
	}

	/** Asks about every client whose name suggests another Type. Changes nothing by itself. */
	@PostMapping("/check-categories")
	public Map<String, Object> checkCategories(@AuthenticationPrincipal SessionUser user) {
		return approvals.checkCategories(user);
	}
}
