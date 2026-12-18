package com.becq.qamanager.settings;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Settings;
import com.becq.qamanager.vault.VaultAccessService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PatchMapping;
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

	private final PermissionService permissions;
	private final UserAdminService users;
	private final RoleAdminService roles;
	private final CompanySettings company;
	private final AuditLogService audit;
	private final VaultAccessService vault;
	private final Settings crm;

	SettingsController(PermissionService permissions, UserAdminService users, RoleAdminService roles,
			CompanySettings company, AuditLogService audit, VaultAccessService vault, Settings crm) {
		this.permissions = permissions;
		this.users = users;
		this.roles = roles;
		this.company = company;
		this.audit = audit;
		this.vault = vault;
		this.crm = crm;
	}

	/**
	 * Everything the app needs once someone is signed in, in one call: the role and what it may do (the sidebar shows
	 * the modules it may view), whether Credential Manager is theirs to open, and the site address QR codes carry.
	 */
	@GetMapping("/me")
	Map<String, Object> me(@AuthenticationPrincipal SessionUser me) {
		Map<String, Object> role = me == null ? Map.of() : permissions.roleOf(me);
		return Map.of("role", role, "permissions", RoleAdminService.keys(permissions.permissionsOf(me)),
				"vaultAllowed", vault.isAllowed(me), "publicBaseUrl", Objects.toString(crm.publicBaseUrl(), ""));
	}

	/** Roles, modules grouped as in the sidebar, and actions, for the Users and Roles screens. */
	@GetMapping("/options")
	Map<String, Object> options(@AuthenticationPrincipal SessionUser me) {
		UserAdminService.requireAdmin(me);
		return Map.of("roles", roles.choices(),
				"baseRoles", RoleAdminService.BASE_ROLES,
				"groups", RoleAdminService.moduleGroups(),
				"actions", Arrays.stream(PermissionAction.values())
					.map(a -> Map.of("key", a.name(), "label", a.label()))
					.toList());
	}

	/* ---------- Users ---------- */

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

	record ActiveRequest(Boolean active) {
	}

	@PatchMapping("/users/{id}/active")
	void setActive(@PathVariable long id, @RequestBody ActiveRequest body, @AuthenticationPrincipal SessionUser me) {
		users.setActive(id, Boolean.TRUE.equals(body.active()), me);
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

	/* ---------- Roles ---------- */

	@GetMapping("/roles")
	List<Map<String, Object>> roles(@AuthenticationPrincipal SessionUser me) {
		return roles.list(me);
	}

	@PostMapping("/roles")
	Map<String, Object> addRole(@RequestBody RoleAdminService.RoleForm form, @AuthenticationPrincipal SessionUser me) {
		return roles.create(form, me);
	}

	@PutMapping("/roles/{id}")
	void updateRole(@PathVariable long id, @RequestBody RoleAdminService.RoleForm form,
			@AuthenticationPrincipal SessionUser me) {
		roles.update(id, form, me);
	}

	@DeleteMapping("/roles/{id}")
	void deleteRole(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		roles.delete(id, me);
	}

	@GetMapping("/roles/{id}/permissions")
	Map<String, Object> rolePermissions(@PathVariable long id, @AuthenticationPrincipal SessionUser me) {
		return roles.permissions(id, me);
	}

	@PutMapping("/roles/{id}/permissions")
	void saveRolePermissions(@PathVariable long id, @RequestBody Map<String, List<String>> body,
			@AuthenticationPrincipal SessionUser me) {
		roles.replacePermissions(id, body, me);
	}

	/* ---------- Company and audit log ---------- */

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
			@Valid @ModelAttribute AuditLogService.Filter filter,
			@RequestParam(defaultValue = "0") @Min(0) int page,
			@RequestParam(defaultValue = "50") @Min(1) @Max(200) int size) {
		return audit.list(me, filter, page, size);
	}

	@GetMapping("/audit/options")
	Map<String, Object> auditOptions(@AuthenticationPrincipal SessionUser me) {
		return audit.options(me);
	}

	@GetMapping("/audit/export")
	ResponseEntity<byte[]> exportAudit(@AuthenticationPrincipal SessionUser me,
			@Valid @ModelAttribute AuditLogService.Filter filter) {
		return ResponseEntity.ok()
			.contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
			.header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"becq-audit-log.csv\"")
			.body(audit.export(me, filter).getBytes(StandardCharsets.UTF_8));
	}
}
