package com.becq.qamanager.vault;

import java.util.List;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.Paged;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Everything here needs the vault to be open in this session. */
@RestController
@RequestMapping("/api/vault")
public class CredentialController {

	public record RevealBody(CredentialService.Use use) {
	}

	public record UsernameBody(String username) {
	}

	/** Never lets the password reach a log through the record's text. */
	public record PasswordBody(String password) {

		@Override
		public String toString() {
			return "PasswordBody[]";
		}
	}

	/** Never lets the passwords reach a log through the record's text. */
	public record ImportBody(List<Map<String, String>> rows, boolean dryRun) {

		@Override
		public String toString() {
			return "ImportBody[]";
		}
	}

	private final VaultSessionService vault;
	private final CredentialService credentials;
	private final CredentialImportService imports;

	public CredentialController(VaultSessionService vault, CredentialService credentials, CredentialImportService imports) {
		this.vault = vault;
		this.credentials = credentials;
		this.imports = imports;
	}

	@GetMapping("/clients")
	public List<CredentialService.ClientOption> clients(@AuthenticationPrincipal SessionUser user, HttpSession session) {
		vault.requireOpen(user, session);
		return credentials.clients();
	}

	@GetMapping("/clients/{clientId}")
	public CredentialService.ClientDetails client(@PathVariable long clientId, @AuthenticationPrincipal SessionUser user,
			HttpSession session) {
		vault.requireOpen(user, session);
		return credentials.client(clientId);
	}

	@GetMapping("/credentials")
	public Paged<CredentialService.LoginRow> logins(@RequestParam(defaultValue = "") String q,
			@RequestParam(defaultValue = "1") int page, @AuthenticationPrincipal SessionUser user, HttpSession session) {
		vault.requireOpen(user, session);
		return credentials.logins(q, page);
	}

	@PostMapping("/credentials/{id}/reveal")
	public ResponseEntity<Map<String, String>> reveal(@PathVariable long id, @RequestBody RevealBody body,
			@AuthenticationPrincipal SessionUser user, HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		return ResponseEntity.ok()
			.cacheControl(CacheControl.noStore())
			.body(Map.of("password", credentials.reveal(user, id, body.use(), ClientInfo.from(request))));
	}

	@PostMapping("/credentials")
	@ResponseStatus(HttpStatus.CREATED)
	public Map<String, Long> create(@RequestBody CredentialForm form, @AuthenticationPrincipal SessionUser user,
			HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		return Map.of("id", credentials.create(user, form, ClientInfo.from(request)));
	}

	@PostMapping("/credentials/import")
	public Map<String, Object> importRows(@RequestBody ImportBody body, @AuthenticationPrincipal SessionUser user,
			HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		return imports.importRows(user, body.rows(), body.dryRun(), ClientInfo.from(request));
	}

	@PutMapping("/credentials/{id}/username")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void updateUsername(@PathVariable long id, @RequestBody UsernameBody body,
			@AuthenticationPrincipal SessionUser user, HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		credentials.updateUsername(user, id, body.username(), ClientInfo.from(request));
	}

	@PutMapping("/credentials/{id}/password")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void updatePassword(@PathVariable long id, @RequestBody PasswordBody body,
			@AuthenticationPrincipal SessionUser user, HttpSession session, HttpServletRequest request) {
		vault.requireOpen(user, session);
		credentials.updatePassword(user, id, body.password(), ClientInfo.from(request));
	}

	@DeleteMapping("/credentials/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @AuthenticationPrincipal SessionUser user, HttpSession session,
			HttpServletRequest request) {
		vault.requireOpen(user, session);
		credentials.delete(user, id, ClientInfo.from(request));
	}
}
