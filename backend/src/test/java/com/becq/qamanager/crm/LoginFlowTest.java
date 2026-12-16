package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Field;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;

import com.becq.qamanager.auth.LoginAttemptLimiter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;

/** Sign-in, lockout, throttling and sign-out, over HTTP as the browser does it. */
class LoginFlowTest extends CrmIntegrationTest {

	private static final String INVALID = "Invalid username or password";

	@Value("${local.server.port}")
	int port;

	@Autowired
	LoginAttemptLimiter limiter;

	/** The per-network failure count is kept in memory for the whole test run: each test starts and ends with none. */
	@BeforeEach
	@AfterEach
	void forgetFailures() throws Exception {
		Field windows = LoginAttemptLimiter.class.getDeclaredField("windows");
		windows.setAccessible(true);
		((Map<?, ?>) windows.get(limiter)).clear();
	}

	@Test
	void rightPasswordSignsInWithANewHttpOnlySession() throws Exception {
		try (Browser browser = new Browser()) {
			assertThat(browser.get("/api/auth/me").statusCode()).isEqualTo(401);
			assertThat(browser.get("/api/clients").statusCode()).isEqualTo(401);
			String before = browser.cookie("BECQSESSION");

			HttpResponse<String> login = browser.login("Engineer", PASSWORD);

			assertThat(login.statusCode()).as("the username is not case-sensitive").isEqualTo(200);
			assertThat(login.body()).contains("\"username\":\"engineer\"").doesNotContainIgnoringCase("password");
			assertThat(browser.cookie("BECQSESSION")).isNotNull().isNotEqualTo(before);
			assertThat(login.headers().allValues("Set-Cookie")).anyMatch(c -> c.startsWith("BECQSESSION=")
					&& c.contains("HttpOnly") && c.contains("SameSite=Strict"));
			assertThat(browser.get("/api/auth/me").body()).contains("\"username\":\"engineer\"");
		}
	}

	@Test
	void wrongPasswordUnknownAndDisabledUsersGetTheSameAnswer() throws Exception {
		jdbc.sql("UPDATE app_user SET active = FALSE WHERE username = 'viewer'").update();
		try (Browser browser = new Browser()) {
			for (String[] attempt : new String[][] { { "engineer", "not-the-password-1" }, { "nobody", PASSWORD },
					{ "viewer", PASSWORD } }) {
				HttpResponse<String> response = browser.login(attempt[0], attempt[1]);
				assertThat(response.statusCode()).as(attempt[0]).isEqualTo(401);
				assertThat(response.body()).as(attempt[0]).contains(INVALID);
			}
			assertThat(browser.login("engineer", "").statusCode()).isEqualTo(400);
			assertThat(browser.get("/api/auth/me").statusCode()).isEqualTo(401);
		}
	}

	@Test
	void signInWithoutTheCsrfTokenIsRefused() throws Exception {
		try (HttpClient http = HttpClient.newHttpClient()) {
			HttpRequest login = HttpRequest.newBuilder(uri("/api/auth/login"))
				.header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString(credentials("engineer", PASSWORD)))
				.build();
			assertThat(http.send(login, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(403);
		}
	}

	@Test
	void fiveWrongPasswordsLockTheAccountUntilAnAdministratorResetsIt() throws Exception {
		try (Browser browser = new Browser(); Browser admin = new Browser()) {
			for (int i = 0; i < 5; i++) {
				assertThat(browser.login("engineer", "not-the-password-" + i).statusCode()).isEqualTo(401);
			}

			HttpResponse<String> locked = browser.login("engineer", PASSWORD);
			assertThat(locked.statusCode()).as("locked, even with the right password").isEqualTo(423);
			assertThat(locked.body()).contains("temporarily locked");
			assertThat(loginOnce("accounts", PASSWORD).statusCode()).as("other accounts").isEqualTo(200);

			assertThat(admin.login("admin", PASSWORD).statusCode()).isEqualTo(200);
			assertThat(admin.get("/api/settings/users").body()).contains("\"locked\":true");
			String newPassword = "harbour-violet-stone-58";
			assertThat(admin.send("POST", "/api/settings/users/" + engineer.id() + "/password",
					"{\"password\":\"" + newPassword + "\"}").statusCode()).isEqualTo(200);
			assertThat(browser.login("engineer", newPassword).statusCode()).isEqualTo(200);
		}
	}

	@Test
	void manyFailuresFromOneNetworkAreThrottled() throws Exception {
		try (Browser browser = new Browser()) {
			for (int i = 0; i < 20; i++) {
				assertThat(browser.login("someone-" + i, "not-the-password").statusCode()).isEqualTo(401);
			}

			HttpResponse<String> throttled = browser.login("engineer", PASSWORD);

			assertThat(throttled.statusCode()).isEqualTo(429);
			assertThat(throttled.headers().firstValue("Retry-After")).isPresent();
			assertThat(browser.get("/api/auth/me").statusCode()).isEqualTo(401);
		}
	}

	@Test
	void signOutEndsTheSessionAndItsCookieCannotBeUsedAgain() throws Exception {
		try (Browser browser = new Browser(); HttpClient replay = HttpClient.newHttpClient()) {
			assertThat(browser.login("engineer", PASSWORD).statusCode()).isEqualTo(200);
			String session = browser.cookie("BECQSESSION");

			assertThat(browser.send("POST", "/api/auth/logout", null).statusCode()).isEqualTo(204);

			assertThat(browser.get("/api/auth/me").statusCode()).isEqualTo(401);
			HttpRequest old = HttpRequest.newBuilder(uri("/api/clients")).header("Cookie", "BECQSESSION=" + session).build();
			assertThat(replay.send(old, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(401);
		}
	}

	@Test
	void disablingAUserOrResettingTheirPasswordEndsTheirOpenSession() throws Exception {
		try (Browser admin = new Browser(); Browser accountsUser = new Browser(); Browser engineerUser = new Browser()) {
			assertThat(admin.login("admin", PASSWORD).statusCode()).isEqualTo(200);
			assertThat(accountsUser.login("accounts", PASSWORD).statusCode()).isEqualTo(200);
			assertThat(engineerUser.login("engineer", PASSWORD).statusCode()).isEqualTo(200);
			assertThat(accountsUser.get("/api/clients").statusCode()).isEqualTo(200);
			assertThat(engineerUser.get("/api/clients").statusCode()).isEqualTo(200);

			assertThat(admin.send("PATCH", "/api/settings/users/" + accounts.id() + "/active", "{\"active\":false}")
				.statusCode()).isEqualTo(200);
			assertThat(admin.send("POST", "/api/settings/users/" + engineer.id() + "/password",
					"{\"password\":\"harbour-violet-stone-58\"}").statusCode()).isEqualTo(200);

			assertThat(accountsUser.get("/api/clients").statusCode()).isEqualTo(401);
			assertThat(engineerUser.get("/api/clients").statusCode()).isEqualTo(401);
			assertThat(loginOnce("accounts", PASSWORD).body()).contains(INVALID);
			assertThat(loginOnce("engineer", PASSWORD).statusCode()).as("old password").isEqualTo(401);
		}
	}

	/* ---------- Helpers ---------- */

	private URI uri(String path) {
		return URI.create("http://127.0.0.1:" + port + path);
	}

	/** Signs in from a fresh browser, closed afterwards. */
	private HttpResponse<String> loginOnce(String username, String password) throws Exception {
		try (Browser browser = new Browser()) {
			return browser.login(username, password);
		}
	}

	private static String credentials(String username, String password) {
		return "{\"username\":\"%s\",\"password\":\"%s\"}".formatted(username, password);
	}

	/** One browser: its own cookies, and the CSRF header on every change, as the frontend sends it. */
	private final class Browser implements AutoCloseable {

		private final CookieManager cookies = new CookieManager();
		private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

		HttpResponse<String> login(String username, String password) throws Exception {
			return send("POST", "/api/auth/login", credentials(username, password));
		}

		HttpResponse<String> get(String path) throws Exception {
			return http.send(HttpRequest.newBuilder(uri(path)).build(), HttpResponse.BodyHandlers.ofString());
		}

		HttpResponse<String> send(String method, String path, String json) throws Exception {
			if (cookie("XSRF-TOKEN") == null) {
				get("/api/auth/csrf");
			}
			HttpRequest.Builder request = HttpRequest.newBuilder(uri(path)).header("X-XSRF-TOKEN", cookie("XSRF-TOKEN"));
			if (json == null) {
				request.method(method, HttpRequest.BodyPublishers.noBody());
			}
			else {
				request.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(json));
			}
			return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
		}

		String cookie(String name) {
			return cookies.getCookieStore()
				.getCookies()
				.stream()
				.filter(c -> c.getName().equals(name))
				.map(HttpCookie::getValue)
				.findFirst()
				.orElse(null);
		}

		@Override
		public void close() {
			http.close();
		}
	}
}
