package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Value;

/** Signs in over real HTTP, so session, CSRF, roles and the JSON error shape are tested together. */
class CrmApiTest extends CrmIntegrationTest {

	private static final String CLIENT_JSON = """
			{"name": "KG Hospital", "type": "HOSPITAL", "city": "Coimbatore", "state": "Tamil Nadu", "contacts": []}""";

	@Value("${local.server.port}")
	int port;

	private final HttpClient http = HttpClient.newHttpClient();

	/** A browser session: keeps cookies and echoes the CSRF token. */
	private final class Browser {

		private final Map<String, String> cookies = new LinkedHashMap<>();

		Browser signIn(String username) throws Exception {
			get("/api/auth/csrf");
			HttpResponse<String> response = post("/api/auth/login",
					"{\"username\": \"" + username + "\", \"password\": \"" + PASSWORD + "\"}");
			assertThat(response.statusCode()).isEqualTo(200);
			return this;
		}

		HttpResponse<String> get(String path) throws Exception {
			return send(HttpRequest.newBuilder().GET(), path);
		}

		HttpResponse<String> post(String path, String json) throws Exception {
			return send(HttpRequest.newBuilder()
				.header("Content-Type", "application/json")
				.header("X-XSRF-TOKEN", cookies.getOrDefault("XSRF-TOKEN", ""))
				.POST(HttpRequest.BodyPublishers.ofString(json)), path);
		}

		private HttpResponse<String> send(HttpRequest.Builder request, String path) throws Exception {
			request.uri(URI.create("http://127.0.0.1:" + port + path));
			if (!cookies.isEmpty()) {
				request.header("Cookie", cookies.entrySet().stream()
					.map(cookie -> cookie.getKey() + "=" + cookie.getValue())
					.collect(Collectors.joining("; ")));
			}
			HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
			for (String header : response.headers().allValues("set-cookie")) {
				String[] pair = header.split(";", 2)[0].split("=", 2);
				cookies.put(pair[0], pair[1]);
			}
			return response;
		}
	}

	@Test
	void everythingNeedsASession() throws Exception {
		for (String path : List.of("/api/clients", "/api/equipment/due", "/api/requests",
				"/api/search?q=kg", "/api/pincodes/641004", "/api/clients/export.csv")) {
			assertThat(new Browser().get(path).statusCode()).as(path).isEqualTo(401);
		}
	}

	@Test
	void engineerGets403OnClientEditsAndNoMoney() throws Exception {
		long id = client("KG Hospital");
		Browser browser = new Browser().signIn("engineer");
		HttpResponse<String> refused = browser.post("/api/clients", CLIENT_JSON);
		assertThat(refused.statusCode()).isEqualTo(403);
		assertThat(refused.body()).contains("not allowed");
		assertThat(browser.get("/api/clients/" + id).body()).contains("KG Hospital").doesNotContain("outstanding");
		assertThat(new Browser().signIn("accounts").get("/api/clients/" + id).body()).doesNotContain("outstanding");
		assertThat(new Browser().signIn("admin").get("/api/clients/" + id).body()).contains("outstanding");
	}

	/** "Rows per page": every paged list takes ?size=, kept between 5 and 100; without it a page holds 50. */
	@Test
	void pagedListsTakeTheRowsPerPage() throws Exception {
		for (int i = 1; i <= 12; i++) {
			client("Hospital " + i);
		}
		Browser browser = new Browser().signIn("admin");
		assertThat(browser.get("/api/clients?page=1&size=10").body()).contains("\"pageSize\":10").contains("\"total\":12");
		assertThat(browser.get("/api/clients?page=2&size=10").body()).contains("Hospital").contains("\"page\":2");
		assertThat(browser.get("/api/clients?page=1&size=1").body()).contains("\"pageSize\":5");
		assertThat(browser.get("/api/clients?page=1&size=9999").body()).contains("\"pageSize\":50");
		assertThat(browser.get("/api/clients?page=1&size=500").body()).contains("\"pageSize\":100");
		assertThat(browser.get("/api/clients?page=1").body()).contains("\"pageSize\":50");
		assertThat(browser.get("/api/requests/items?page=1&size=25").body()).contains("\"pageSize\":25");
	}

	@Test
	void writesNeedTheCsrfToken() throws Exception {
		Browser browser = new Browser().signIn("admin");
		browser.cookies.put("XSRF-TOKEN", "");
		assertThat(browser.post("/api/clients", CLIENT_JSON).statusCode()).isEqualTo(403);
		assertThat(count("client")).isZero();
	}

	@Test
	void errorsNameTheField() throws Exception {
		Browser browser = new Browser().signIn("admin");
		HttpResponse<String> wrong = browser.post("/api/clients",
				CLIENT_JSON.replace("\"contacts\"", "\"gstin\": \"32AABCK1234F1Z6\", \"contacts\""));
		assertThat(wrong.statusCode()).isEqualTo(400);
		assertThat(wrong.body()).contains("\"field\":\"gstin\"").contains("Kerala");
		assertThat(browser.post("/api/clients", CLIENT_JSON).statusCode()).isEqualTo(200);
		assertThat(browser.post("/api/clients", CLIENT_JSON).statusCode()).isEqualTo(409);
		assertThat(browser.get("/api/clients/999").statusCode()).isEqualTo(404);
	}

	@Test
	void badInputIsRefusedWithoutInternals() throws Exception {
		Browser browser = new Browser().signIn("admin");
		for (HttpResponse<String> response : List.of(browser.get("/api/clients/abc"),
				browser.get("/api/requests?from=yesterday"), browser.post("/api/clients", "{\"nabhValidUntil\": \"soon\"}"),
				browser.post("/api/equipment", "{not json"))) {
			assertThat(response.statusCode()).isEqualTo(400);
			assertThat(response.body()).contains("\"error\"").doesNotContain("Exception", "java.");
		}
	}

	/** Found by trying to break the API: these used to crash, save nonsense or give a misleading message. */
	@Test
	void hostileInputIsRefusedCleanly() throws Exception {
		Browser browser = new Browser().signIn("admin");
		for (String path : List.of("/api/clients?q=%00", "/api/search?q=a%00b", "/api/clients?type=%00",
				"/api/pincodes/%C3%A9", "/api/equipment?q=%5C%25_")) {
			assertThat(browser.get(path).statusCode()).as(path).isEqualTo(200);
		}
		assertThat(browser.get("/api/requests?from=%2B99999999-01-01").statusCode()).isEqualTo(400);
		Map<String, String> refusals = new LinkedHashMap<>();
		refusals.put("contacts", CLIENT_JSON.replace("[]", "[null]"));
		refusals.put("nabhNextAssessment",
				CLIENT_JSON.replace("\"contacts\"", "\"nabhNextAssessment\": \"+99999999-01-01\", \"contacts\""));
		refusals.put("phone", CLIENT_JSON.replace("\"contacts\"", "\"phone\": \"abcd efg\", \"contacts\""));
		for (Map.Entry<String, String> refusal : refusals.entrySet()) {
			HttpResponse<String> response = browser.post("/api/clients", refusal.getValue());
			assertThat(response.statusCode()).as(refusal.getKey()).isEqualTo(400);
			assertThat(response.body()).contains("\"field\":\"" + refusal.getKey() + "\"");
		}
		long client = client("Probe Hospital");
		for (String field : List.of("lastQaDate", "installationDate")) {
			HttpResponse<String> response = browser.post("/api/equipment", "{\"clientId\": " + client
					+ ", \"modality\": \"OPG\", \"serialNo\": \"P1\", \"" + field + "\": \"0026-11-22\"}");
			assertThat(response.statusCode()).isEqualTo(400);
			assertThat(response.body()).contains("\"field\":\"" + field + "\"").contains("1950");
		}
		long machine = machine(client, "P2", null);
		assertThat(browser.post("/api/equipment/" + machine + "/decommission",
				"{\"reason\": \"Sold to dealer\", \"date\": \"-99999-01-01\"}").statusCode()).isEqualTo(400);
		// A request is made only by approving a signed SRF, so there is no address that takes a hand-made one.
		assertThat(browser.post("/api/requests", "{\"clientId\": " + client + ", \"requestDate\": \"0026-01-01\", \"items\": "
				+ "[{\"equipmentId\": " + machine + ", \"serviceType\": \"QA_TEST\"}]}").statusCode()).isEqualTo(405);
		assertThat(count("service_request")).isZero();
		assertThat(count("equipment")).isEqualTo(1);
	}

	/** Found by sending every endpoint nonsense: each of these answered "server error". */
	@Test
	void nonsenseIsNeverAServerError() throws Exception {
		Browser browser = new Browser().signIn("admin");
		for (String path : List.of("/api/compliance/aerb/authorisations?q=%00", "/api/compliance/instruments?q=%00",
				"/api/compliance/aerb/authorisations/picker/clients?q=%00")) {
			assertThat(browser.get(path).statusCode()).as(path).isEqualTo(200);
		}
		for (String path : List.of("/api/reports?page=-1&size=-1", "/api/reports/machine/0", "/api/settings/audit?q=" + "y".repeat(200))) {
			assertThat(browser.get(path).statusCode()).as(path).isEqualTo(400);
		}
		assertThat(browser.post("/api/staff/people", "{}").statusCode()).isEqualTo(400);
		assertThat(browser.post("/api/reminders/templates", "{}").statusCode()).isEqualTo(400);
		assertThat(browser.post("/api/staff/people", "{\"staff\": {\"name\": \"a\\u0000b\"}}").statusCode()).isEqualTo(400);
	}

	/** Amounts the columns can't hold and years that are typing mistakes are explained, not a server error or saved. */
	@Test
	void impossibleAmountsAndDatesAreRefused() throws Exception {
		Browser browser = new Browser().signIn("admin");
		browser.post("/api/clients", CLIENT_JSON);
		long client = jdbc.sql("SELECT id FROM client").query(Long.class).single();
		String line = ", \"lines\": [{\"description\": \"QA\", \"sacCode\": \"998346\", \"quantity\": 9999, \"unitPrice\": %s}]}";
		for (String price : List.of("99999999999", "1e999999999", "999999999")) {
			HttpResponse<String> quote = browser.post("/api/accounts/quotations", "{\"clientId\": " + client + line.formatted(price));
			assertThat(quote.statusCode()).as(price).isEqualTo(400);
			assertThat(quote.body()).as(price).contains("100 crore");
		}
		for (String amount : List.of("9999999999999999", "1e999999999")) {
			assertThat(browser.post("/api/accounts/expenses", "{\"category\": \"TRAVEL\", \"description\": \"Bus\", \"mode\": \"CASH\", \"amount\": "
					+ amount + "}").body()).as(amount).contains("100 crore");
		}
		for (String wrong : List.of("\"joinedOn\": \"0026-01-01\"", "\"rsoValidUntil\": \"9999-01-01\"",
				"\"tldNextExchange\": \"0026-01-01\"", "\"email\": \"abc\"", "\"phone\": \"abc\"")) {
			assertThat(browser.post("/api/staff/people", "{\"staff\": {\"name\": \"Arun\", " + wrong + "}}").statusCode()).as(wrong)
				.isEqualTo(400);
		}
		assertThat(browser.post("/api/equipment", "{\"clientId\": " + client + ", \"modality\": \"C_ARM\", \"serialNo\": \"K1\", \"maxKvp\": 201}").body())
			.contains("between 0.01 and 200");
		assertThat(browser.get("/api/requests?from=2026-12-31&to=2026-12-01").statusCode()).isEqualTo(400);
		assertThat(browser.get("/api/requests/items?from=2026-12-31&to=2026-12-01").statusCode()).isEqualTo(400);
	}

	@Test
	void mainFlowOverHttp() throws Exception {
		Browser browser = new Browser().signIn("admin");
		assertThat(browser.post("/api/clients", CLIENT_JSON).body()).contains("\"clientCode\":\"CL-0001\"");
		long client = jdbc.sql("SELECT id FROM client").query(Long.class).single();
		assertThat(browser.post("/api/equipment", "{\"clientId\": " + client
				+ ", \"modality\": \"C_ARM\", \"serialNo\": \"CF-20391\", \"lastQaDate\": \"2026-11-22\"}").statusCode())
			.isEqualTo(200);
		long machine = jdbc.sql("SELECT id FROM equipment").query(Long.class).single();
		assertThat(browser.get("/api/equipment/" + machine).body()).contains("\"nextDueDate\":\"2028-11-21\"");
		// No request can be raised over the API: it comes only from an approved SRF.
		assertThat(browser.post("/api/requests", "{}").statusCode()).isEqualTo(405);
		// The pending work as an approved SRF makes it (see SrfModuleTest).
		request(client, machine);
		assertThat(browser.get("/api/requests?status=NEW").body()).contains("KG Hospital");
		assertThat(browser.get("/api/equipment?clientId=" + client).body()).contains("QA_TEST=BRS/26/RN/0001");
		HttpResponse<String> csv = browser.get("/api/clients/export.csv");
		assertThat(csv.headers().firstValue("content-type").orElse("")).startsWith("text/csv");
		assertThat(csv.body()).contains("KG Hospital");
		assertThat(browser.get("/api/pincodes/641004").body()).isEqualTo("{\"items\":[]}");
	}
}
