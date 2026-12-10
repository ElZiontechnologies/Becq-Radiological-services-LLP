package com.becq.qamanager.settings;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/settings")
@Validated
class SettingsController {

	private final ModuleAccess access;
	private final UserAdminService users;
	private final CompanySettings company;
	private final AuditLogService audit;

	SettingsController(ModuleAccess access, UserAdminService users, CompanySettings company, AuditLogService audit) {
		this.access = access;
		this.users = users;
		this.company = company;
		this.audit = audit;
	}

	/** The modules the signed-in user may open; the sidebar shows only these. */
	@GetMapping("/me")
	Map<String, Object> me(@AuthenticationPrincipal SessionUser me) {
		return Map.of("modules", access.modulesOf(me).stream().map(AppModule::key).toList());
	}

	/** Roles and modules to choose from when adding a user. */
	@GetMapping("/options")
	Map<String, Object> options(@AuthenticationPrincipal SessionUser me) {
		UserAdminService.requireAdmin(me);
		return Map.of("roles", UserAdminService.ROLES,
				"modules", Arrays.stream(AppModule.values()).map(m -> Map.of("key", m.key(), "label", m.label())).toList());
	}

	@GetMapping("/users")
	List<Map<String, Object>> users(@AuthenticationPrincipal SessionUser me) {
		return users.list(me);
	}

	@PostMapping("/users")
	Map<String, Object> addUser(@RequestBody UserAdminService.UserForm form, @AuthenticationPrincipal SessionUser me) {
		return users.create(form, me);
	}

	@PutMapping("/users/{id}")
	void updateUser(@PathVariable long id, @RequestBody UserAdminService.UserForm form,
			@AuthenticationPrincipal SessionUser me) {
		users.update(id, form, me);
	}

	record PasswordRequest(String password) {

		@Override
		public String toString() {
			return "PasswordRequest[hidden]";
		}
	}

	@PostMapping("/users/{id}/password")
	void resetPassword(@PathVariable long id, @RequestBody PasswordRequest body, @AuthenticationPrincipal SessionUser me) {
		users.resetPassword(id, body.password(), me);
	}

	@GetMapping("/company")
	Map<String, Object> company(@AuthenticationPrincipal SessionUser me) {
		return company.get(me);
	}

	@PutMapping("/company")
	Map<String, Object> saveCompany(@RequestBody CompanySettings.CompanyForm form, @AuthenticationPrincipal SessionUser me) {
		return company.save(form, me);
	}

	@GetMapping("/audit")
	Map<String, Object> audit(@AuthenticationPrincipal SessionUser me,
			@RequestParam(required = false) @Size(max = 100) String q,
			@RequestParam(defaultValue = "0") @Min(0) int page,
			@RequestParam(defaultValue = "50") @Min(1) @Max(200) int size) {
		return audit.list(me, q, page, size);
	}
}
