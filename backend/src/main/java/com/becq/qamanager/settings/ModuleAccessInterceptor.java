package com.becq.qamanager.settings;

import java.io.IOException;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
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
import static com.becq.qamanager.settings.AppModule.STAFF;
import static com.becq.qamanager.settings.AppModule.ULR;

/**
 * Refuses API calls the signed-in user's role has no permission for. Each call needs one action on one of the
 * modules that own its API; the role checks inside each module still apply on top.
 * <p>
 * Clients, equipment and service requests are looked up by several pages, so anyone signed in may read them;
 * changing them needs the action on one of the modules that change them. Calls without a signed-in user are left to
 * Spring Security (clients signing a form remotely are not signed in).
 */
class ModuleAccessInterceptor implements HandlerInterceptor {

	/** API prefix and the modules that may use it. */
	private record Rule(String prefix, boolean sharedLookup, Set<AppModule> modules) {
	}

	/** What a call needs: the action on at least one of the modules. */
	record Requirement(Set<AppModule> modules, PermissionAction action) {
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
			new Rule("/api/srf", false, EnumSet.of(SRF)),
			// Everything but "My work" (see ALWAYS_OPEN).
			new Rule("/api/staff", false, EnumSet.of(STAFF)),
			new Rule("/api/clients", true, EnumSet.of(CLIENT, EQUIPMENT, ULR, SCHEDULER, ACCOUNTS)),
			new Rule("/api/equipment", true, EnumSet.of(EQUIPMENT, CLIENT, ULR, SCHEDULER)),
			new Rule("/api/requests", true, EnumSet.of(ULR, SCHEDULER, CLIENT, EQUIPMENT, ACCOUNTS)));

	/** Staff Management → My work: everyone's own work. The service lets only the assignee (or a manager) act. */
	private static final Pattern ALWAYS_OPEN = Pattern
		.compile("/api/staff/(me|my-work|my-work/count|tasks/\\d+/(start|complete|photo|history))");

	/** Sign-offs: authorising or returning a report, opening an issued one for amendment, accepting a client's
	 * signed SRF (review, approve or return it), reopening a finished task. */
	private static final Pattern APPROVE = Pattern
		.compile("/api/(reports/\\d+/(authorise|return|amend)|srf/\\d+/(review|approve|return)|staff/tasks/\\d+/reopen)");

	/** POSTs that only read: a report's calculation, a reminder preview, opening the vault and revealing a password. */
	private static final Pattern READS = Pattern
		.compile("/api/(reports/calculate|reminders/preview|vault/(open|touch|lock)|vault/credentials/\\d+/reveal)");

	/** Downloads: exports, and an SRF as PDF or Word. */
	private static final Pattern EXPORT = Pattern.compile("/api/(.+/export[^/]*|srf/\\d+/(pdf|word))");

	private static final Pattern ID = Pattern.compile("/\\d+(/|$)");

	private final PermissionService permissions;

	ModuleAccessInterceptor(PermissionService permissions) {
		this.permissions = permissions;
	}

	/** What a call needs, or empty when any signed-in user may make it. */
	static Optional<Requirement> required(String method, String path) {
		if ("OPTIONS".equals(method) || ALWAYS_OPEN.matcher(path).matches()) {
			return Optional.empty();
		}
		Optional<Rule> rule = RULES.stream()
			.filter(r -> path.equals(r.prefix()) || path.startsWith(r.prefix() + "/"))
			.findFirst();
		if (rule.isEmpty()) {
			return Optional.empty();
		}
		PermissionAction action = action(method, path);
		if (rule.get().sharedLookup() && action == PermissionAction.VIEW) {
			return Optional.empty();
		}
		return Optional.of(new Requirement(rule.get().modules(), action));
	}

	static PermissionAction action(String method, String path) {
		boolean read = "GET".equals(method) || "HEAD".equals(method);
		if (read) {
			return EXPORT.matcher(path).matches() ? PermissionAction.EXPORT : PermissionAction.VIEW;
		}
		if ("DELETE".equals(method)) {
			return PermissionAction.DELETE;
		}
		if ("PUT".equals(method) || "PATCH".equals(method)) {
			return PermissionAction.UPDATE;
		}
		// POST
		if (APPROVE.matcher(path).matches()) {
			return PermissionAction.APPROVE;
		}
		if (READS.matcher(path).matches()) {
			return PermissionAction.VIEW;
		}
		// Records that are deleted, or withdrawn (reports keep their number), by a POST.
		if (path.endsWith("/delete") || path.endsWith("/withdraw")) {
			return PermissionAction.DELETE;
		}
		return ID.matcher(path).find() ? PermissionAction.UPDATE : PermissionAction.CREATE;
	}

	@Override
	public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws IOException {
		Optional<Requirement> needed = required(request.getMethod(), request.getRequestURI());
		if (needed.isEmpty()) {
			return true;
		}
		Authentication auth = SecurityContextHolder.getContext().getAuthentication();
		// Unauthenticated calls are refused by Spring Security before they reach here.
		if (auth == null || !(auth.getPrincipal() instanceof SessionUser user)
				|| PermissionService.hasAny(permissions.permissionsOf(user), needed.get().modules(), needed.get().action())) {
			return true;
		}
		String names = needed.get().modules().stream().map(AppModule::label).collect(Collectors.joining(" or "));
		response.setStatus(HttpStatus.FORBIDDEN.value());
		response.setContentType(MediaType.APPLICATION_JSON_VALUE);
		response.setCharacterEncoding("UTF-8");
		response.getWriter().write("{\"error\":\"Your role has no " + needed.get().action().label().toLowerCase(Locale.ROOT)
				+ " permission on " + names + ". Ask an administrator.\"}");
		return false;
	}
}
