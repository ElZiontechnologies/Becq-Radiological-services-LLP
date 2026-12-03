package com.becq.qamanager.vault;

import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.Paged;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Everything here needs the vault to be open in this session. */
@RestController
@RequestMapping("/api/vault")
public class CredentialController {

	private final VaultSessionService vault;
	private final CredentialService credentials;

	public CredentialController(VaultSessionService vault, CredentialService credentials) {
		this.vault = vault;
		this.credentials = credentials;
	}

	@GetMapping("/clients")
	public Paged<CredentialService.ClientRow> search(@RequestParam(defaultValue = "") String q,
			@RequestParam(defaultValue = "1") int page, @AuthenticationPrincipal SessionUser user, HttpSession session) {
		vault.requireOpen(user, session);
		return credentials.search(q, page);
	}

	@GetMapping("/clients/{clientId}")
	public CredentialService.ClientVault client(@PathVariable long clientId, @AuthenticationPrincipal SessionUser user,
			HttpSession session) {
		vault.requireOpen(user, session);
		return credentials.client(clientId);
	}

	@PostMapping("/credentials")
	@ResponseStatus(HttpStatus.CREATED)
	public Map<String, Long> create(@RequestBody CredentialForm form, @AuthenticationPrincipal SessionUser user,
			HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		return Map.of("id", credentials.create(user, form, ClientInfo.from(request)));
	}

	@PutMapping("/credentials/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void update(@PathVariable long id, @RequestBody CredentialForm form,
			@AuthenticationPrincipal SessionUser user, HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		credentials.update(user, id, form, ClientInfo.from(request));
	}

	@DeleteMapping("/credentials/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @AuthenticationPrincipal SessionUser user, HttpSession session,
			HttpServletRequest request) {
		vault.requireOpen(user, session);
		credentials.delete(user, id, ClientInfo.from(request));
	}
}
