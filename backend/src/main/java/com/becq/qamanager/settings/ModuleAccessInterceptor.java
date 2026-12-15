package com.becq.qamanager.settings;

import java.io.IOException;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

import com.becq.qamanager.auth.SessionUser;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;

import static com.becq.qamanager.settings.AppModule.ACCOUNTS;
import static com.becq.qamanager.settings.AppModule.CLIENT;
import static com.becq.qamanager.settings.AppModule.CLIENT_FEEDBACK;
import static com.becq.qamanager.settings.AppModule.COMPLIANCE;
import static com.becq.qamanager.settings.AppModule.CREDENTIAL_MANAGER;
import static com.becq.qamanager.settings.AppModule.EQUIPMENT;
import static com.becq.qamanager.settings.AppModule.QA_TESTING;
import static com.becq.qamanager.settings.AppModule.REPORTS;
import static com.becq.qamanager.settings.AppModule.SCHEDULER;
import static com.becq.qamanager.settings.AppModule.SRF;
import static com.becq.qamanager.settings.AppModule.ULR;

/**
 * Refuses API calls for modules the signed-in user has not been given. Role rules inside each module still apply.
 * <p>
 * APIs that belong to one module are closed completely. Clients, equipment and service requests are looked up by
 * several pages, so anyone signed in may read them; changing them needs one of the modules that change them.
 */
class ModuleAccessInterceptor implements HandlerInterceptor {

	/** API prefix and the modules that may use it. */
	private record Rule(String prefix, boolean writesOnly, Set<AppModule> modules) {
	}

	private static final List<Rule> RULES = List.of(
			new Rule("/api/accounts", false, EnumSet.of(ACCOUNTS)),
			new Rule("/api/compliance", false, EnumSet.of(COMPLIANCE)),
			new Rule("/api/feedback", false, EnumSet.of(CLIENT_FEEDBACK)),
			// Reminders are sent from the ULR register and from the Scheduler's renewal list.
			new Rule("/api/reminders", false, EnumSet.of(ULR, SCHEDULER)),
			new Rule("/api/files", false, EnumSet.of(COMPLIANCE)),
			new Rule("/api/qa-reports", false, EnumSet.of(COMPLIANCE)),
			new Rule("/api/vault", false, EnumSet.of(CREDENTIAL_MANAGER)),
			// The ULR page plans visits from its rows.
			new Rule("/api/scheduler", false, EnumSet.of(SCHEDULER, ULR)),
			new Rule("/api/reports", false, EnumSet.of(QA_TESTING, REPORTS)),
			// Clients who sign a form remotely are not signed in, and calls without a user are not checked here.
			new Rule("/api/srf", false, EnumSet.of(SRF)),
			new Rule("/api/clients", true, EnumSet.of(CLIENT, EQUIPMENT, ULR, SCHEDULER, ACCOUNTS)),
			new Rule("/api/equipment", true, EnumSet.of(EQUIPMENT, CLIENT, ULR, SCHEDULER)),
			new Rule("/api/requests", true, EnumSet.of(ULR, SCHEDULER, CLIENT, EQUIPMENT, ACCOUNTS)));

	private final ModuleAccess access;

	ModuleAccessInterceptor(ModuleAccess access) {
		this.access = access;
	}

	/** The modules a call needs, or empty when any signed-in user may make it. */
	static Optional<Set<AppModule>> required(String method, String path) {
		boolean write = !("GET".equals(method) || "HEAD".equals(method) || "OPTIONS".equals(method));
		return RULES.stream()
			.filter(rule -> path.equals(rule.prefix()) || path.startsWith(rule.prefix() + "/"))
			.findFirst()
			.filter(rule -> write || !rule.writesOnly())
			.map(Rule::modules);
	}

	@Override
	public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws IOException {
		Optional<Set<AppModule>> needed = required(request.getMethod(), request.getRequestURI());
		if (needed.isEmpty()) {
			return true;
		}
		Authentication auth = SecurityContextHolder.getContext().getAuthentication();
		// Unauthenticated calls are refused by Spring Security before they reach here.
		if (auth == null || !(auth.getPrincipal() instanceof SessionUser user) || access.hasAny(user, needed.get())) {
			return true;
		}
		String names = needed.get().stream().map(AppModule::label).collect(Collectors.joining(" or "));
		response.setStatus(HttpStatus.FORBIDDEN.value());
		response.setContentType(MediaType.APPLICATION_JSON_VALUE);
		response.getWriter().write("{\"error\":\"You don't have access to " + names
				+ ". Ask an administrator to open it for you.\"}");
		return false;
	}
}
