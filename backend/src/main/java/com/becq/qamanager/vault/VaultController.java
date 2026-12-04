package com.becq.qamanager.vault;

import java.util.List;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/vault")
public class VaultController {

	private final VaultSessionService sessions;
	private final VaultAccessService access;

	public VaultController(VaultSessionService sessions, VaultAccessService access) {
		this.sessions = sessions;
		this.access = access;
	}

	@GetMapping("/state")
	public VaultSessionService.State state(@AuthenticationPrincipal SessionUser user, HttpSession session) {
		return sessions.state(user, session);
	}

	@PostMapping("/open")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void open(@RequestBody AuthenticatorController.CodeBody body, @AuthenticationPrincipal SessionUser user,
			HttpSession session, HttpServletRequest request) {
		sessions.open(user, body.code(), session, ClientInfo.from(request));
	}

	/** Sent while the person is working in the open vault, so it does not count as idle. */
	@PostMapping("/touch")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void touch(@AuthenticationPrincipal SessionUser user, HttpSession session) {
		sessions.requireOpen(user, session);
	}

	@PostMapping("/lock")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void lock(@AuthenticationPrincipal SessionUser user, HttpSession session, HttpServletRequest request) {
		sessions.lock(user, session, ClientInfo.from(request));
	}

	@GetMapping("/access")
	public List<VaultAccessService.Member> members(@AuthenticationPrincipal SessionUser user) {
		return access.members(user);
	}

	@PutMapping("/access/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void grant(@PathVariable long userId, @AuthenticationPrincipal SessionUser user, HttpServletRequest request) {
		access.grant(user, userId, ClientInfo.from(request));
	}

	@DeleteMapping("/access/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void revoke(@PathVariable long userId, @AuthenticationPrincipal SessionUser user, HttpServletRequest request) {
		access.revoke(user, userId, ClientInfo.from(request));
	}
}
