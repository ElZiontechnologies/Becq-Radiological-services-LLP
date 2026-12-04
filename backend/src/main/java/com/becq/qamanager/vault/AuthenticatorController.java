package com.becq.qamanager.vault;

import jakarta.servlet.http.HttpServletRequest;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/vault/authenticator")
public class AuthenticatorController {

	public record PasswordBody(String password) {
	}

	public record CodeBody(String code) {
	}

	public record ResetBody(long adminId, String password) {
	}

	public record EnabledBody(long adminId, boolean enabled, String password) {
	}

	private final AuthenticatorService service;

	public AuthenticatorController(AuthenticatorService service) {
		this.service = service;
	}

	@GetMapping
	public AuthenticatorService.Status status(@AuthenticationPrincipal SessionUser user) {
		return service.status(user);
	}

	@PostMapping("/setup")
	public ResponseEntity<AuthenticatorService.Setup> setup(@RequestBody PasswordBody body,
			@AuthenticationPrincipal SessionUser user, HttpServletRequest request) {
		return ResponseEntity.ok()
			.cacheControl(CacheControl.noStore())
			.body(service.setup(user, body.password(), ClientInfo.from(request)));
	}

	@PostMapping("/activate")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void activate(@RequestBody CodeBody body, @AuthenticationPrincipal SessionUser user,
			HttpServletRequest request) {
		service.activate(user, body.code(), ClientInfo.from(request));
	}

	@PostMapping("/enabled")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void setEnabled(@RequestBody EnabledBody body, @AuthenticationPrincipal SessionUser user,
			HttpServletRequest request) {
		service.setEnabled(user, body.adminId(), body.enabled(), body.password(), ClientInfo.from(request));
	}

	@PostMapping("/reset")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void reset(@RequestBody ResetBody body, @AuthenticationPrincipal SessionUser user,
			HttpServletRequest request) {
		service.reset(user, body.adminId(), body.password(), ClientInfo.from(request));
	}
}
