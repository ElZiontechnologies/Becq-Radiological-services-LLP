package com.becq.qamanager.auth;

import java.util.List;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

	private final LoginService loginService;
	private final FirstAdminService firstAdminService;
	private final SecurityContextRepository securityContextRepository;
	private final CsrfTokenRepository csrfTokenRepository;
	private final SecurityContextHolderStrategy contextHolder = SecurityContextHolder.getContextHolderStrategy();

	public AuthController(LoginService loginService, FirstAdminService firstAdminService,
			SecurityContextRepository securityContextRepository, CsrfTokenRepository csrfTokenRepository) {
		this.loginService = loginService;
		this.firstAdminService = firstAdminService;
		this.securityContextRepository = securityContextRepository;
		this.csrfTokenRepository = csrfTokenRepository;
	}

	/** Issues the XSRF-TOKEN cookie. The frontend calls this before its first POST. */
	@GetMapping("/csrf")
	public Map<String, String> csrf(CsrfToken token) {
		return Map.of("token", token.getToken());
	}

	@PostMapping("/login")
	public ResponseEntity<Map<String, Object>> login(@Valid @RequestBody LoginRequest body,
			HttpServletRequest request, HttpServletResponse response) {

		LoginResult result = loginService.login(body.username(), body.password(), ClientInfo.from(request));

		return switch (result) {
			case LoginResult.Success success -> {
				startSession(success.user(), request, response);
				yield ResponseEntity.ok(Map.of("user", view(success.user())));
			}
			case LoginResult.InvalidCredentials invalid ->
				error(HttpStatus.UNAUTHORIZED, "Invalid username or password");
			case LoginResult.Locked locked ->
				error(HttpStatus.LOCKED, "Too many failed attempts. This account is temporarily locked. "
						+ "Try again later or contact an administrator.");
			case LoginResult.Throttled throttled -> ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
				.header(HttpHeaders.RETRY_AFTER, String.valueOf(throttled.retryAfterSeconds()))
				.body(Map.of("error", "Too many failed sign-in attempts from this network. Try again later."));
		};
	}

	/** True until the first administrator has been created. */
	@GetMapping("/setup")
	public Map<String, Boolean> setupStatus() {
		return Map.of("required", firstAdminService.isRequired());
	}

	/** Creates the first administrator and signs them in. Refused once any account exists. */
	@PostMapping("/setup")
	public ResponseEntity<Map<String, Object>> setup(@Valid @RequestBody SetupRequest body,
			HttpServletRequest request, HttpServletResponse response) {

		return switch (firstAdminService.createFirstAdmin(body, ClientInfo.from(request))) {
			case SetupResult.Created created -> {
				startSession(created.user(), request, response);
				yield ResponseEntity.ok(Map.of("user", view(created.user())));
			}
			case SetupResult.AlreadyDone() ->
				error(HttpStatus.CONFLICT, "An administrator already exists. Sign in instead.");
			case SetupResult.Rejected rejected -> error(HttpStatus.BAD_REQUEST, rejected.reason());
		};
	}

	@GetMapping("/me")
	public ResponseEntity<Map<String, Object>> me(@AuthenticationPrincipal SessionUser user,
			HttpServletRequest request, HttpServletResponse response) {
		if (user == null || !loginService.isActive(user.id())) {
			Authentication authentication = contextHolder.getContext().getAuthentication();
			new SecurityContextLogoutHandler().logout(request, response, authentication);
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
		}
		return ResponseEntity.ok(Map.of("user", view(user)));
	}

	private void startSession(SessionUser user, HttpServletRequest request, HttpServletResponse response) {
		// Throw away any session from before sign-in so an attacker can't plant a known session id.
		HttpSession previous = request.getSession(false);
		if (previous != null) {
			previous.invalidate();
		}
		request.getSession(true);

		var authentication = UsernamePasswordAuthenticationToken.authenticated(user, null,
				List.of(new SimpleGrantedAuthority("ROLE_" + user.role())));
		SecurityContext context = contextHolder.createEmptyContext();
		context.setAuthentication(authentication);
		contextHolder.setContext(context);
		securityContextRepository.saveContext(context, request, response);

		// Issue a fresh CSRF token for the signed-in session.
		csrfTokenRepository.saveToken(csrfTokenRepository.generateToken(request), request, response);
	}

	private static Map<String, String> view(SessionUser user) {
		return Map.of("username", user.username(), "name", user.name(), "role", user.role());
	}

	private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
		return ResponseEntity.status(status).body(Map.of("error", message));
	}
}
