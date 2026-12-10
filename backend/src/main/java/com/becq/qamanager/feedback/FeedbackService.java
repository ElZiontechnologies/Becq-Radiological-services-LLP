package com.becq.qamanager.feedback;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.settings.ActivityLog;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Client feedback: the responses of BECQ's Google Form, read from the form's responses sheet as CSV. Nothing is
 * stored here; the sheet stays the record, and the page shows its columns as they are.
 * <p>
 * An administrator pastes the sheet's link once, in Settings → Security (app_setting {@code feedback_sheet_url}). The link must be a Google
 * Sheets address: either the sheet shared as "Anyone with the link can view", or File → Share → Publish to web.
 */
@Service
public class FeedbackService {

	private static final Logger LOG = LoggerFactory.getLogger(FeedbackService.class);

	static final String SETTING = "feedback_sheet_url";

	/** The sheet is read again once a day; the page's Refresh button reads it at once. */
	private static final Duration FRESH = Duration.ofDays(1);

	private static final int MAX_BYTES = 5 * 1024 * 1024;

	/** docs.google.com/spreadsheets/d/{id}/edit#gid=123 */
	private static final Pattern SHARED = Pattern.compile("^https://docs\\.google\\.com/spreadsheets/(?:u/\\d+/)?d/([A-Za-z0-9_-]{20,})(?:[/?#].*)?$");

	/** docs.google.com/spreadsheets/d/e/{id}/pub?gid=0&single=true&output=csv */
	private static final Pattern PUBLISHED = Pattern.compile("^https://docs\\.google\\.com/spreadsheets/(?:u/\\d+/)?d/e/([A-Za-z0-9_-]{20,})/pub(?:html)?(?:[?#].*)?$");

	private static final Pattern GID = Pattern.compile("[?#&]gid=(\\d+)");

	private record Fetched(String url, Instant at, List<String> headers, List<List<String>> rows) {
	}

	private final JdbcClient jdbc;
	private final ActivityLog activity;
	private final HttpClient http = HttpClient.newBuilder()
		.connectTimeout(Duration.ofSeconds(10))
		.followRedirects(HttpClient.Redirect.NORMAL)
		.build();

	private volatile Fetched last;

	public FeedbackService(JdbcClient jdbc, ActivityLog activity) {
		this.jdbc = jdbc;
		this.activity = activity;
	}

	/** The responses, newest first. {@code fresh} skips the one-minute reuse (the Refresh button). */
	public Map<String, Object> responses(SessionUser me, boolean fresh) {
		String link = link();
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("canEdit", isAdmin(me));
		out.put("configured", !link.isEmpty());
		if (link.isEmpty()) {
			out.put("headers", List.of());
			out.put("rows", List.of());
			return out;
		}
		// A sheet that stops working is reported on the page, so an administrator can still reach the link there.
		try {
			Fetched sheet = fetch(csvUrl(link), fresh);
			out.put("headers", sheet.headers());
			out.put("rows", sheet.rows().reversed());
			out.put("fetchedAt", sheet.at().toString());
		}
		catch (ApiException ex) {
			out.put("error", ex.getMessage());
			out.put("headers", List.of());
			out.put("rows", List.of());
		}
		return out;
	}

	/** The saved link, for Settings → Security. */
	public Map<String, Object> savedLink(SessionUser me) {
		requireAdmin(me);
		String link = link();
		return Map.of("link", link, "connected", !link.isEmpty());
	}

	/** Saves the sheet's link after reading it once, so a link that does not work is refused here, not on the page. */
	@Transactional
	public Map<String, Object> saveLink(String value, SessionUser me) {
		requireAdmin(me);
		String link = value == null ? "" : value.strip();
		if (link.length() > 500) {
			throw ApiException.invalid("link", "Keep the link under 500 characters");
		}
		if (!link.isEmpty()) {
			String csv = csvUrl(link);
			try {
				fetch(csv, true);
			}
			catch (ApiException ex) {
				throw ApiException.invalid("link", ex.getMessage());
			}
		}
		jdbc.sql("""
				INSERT INTO app_setting (key, value) VALUES (:key, :value)
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""")
			.param("key", SETTING)
			.param("value", link)
			.update();
		activity.record(me, link.isEmpty() ? "Removed the client feedback sheet" : "Set the client feedback sheet");
		return savedLink(me);
	}

	/** The CSV address of a Google Sheets link, or a refusal naming what to paste instead. */
	static String csvUrl(String link) {
		Matcher gid = GID.matcher(link);
		String tab = gid.find() ? gid.group(1) : null;
		Matcher published = PUBLISHED.matcher(link);
		if (published.matches()) {
			return "https://docs.google.com/spreadsheets/d/e/" + published.group(1) + "/pub?output=csv"
					+ (tab == null ? "" : "&single=true&gid=" + tab);
		}
		Matcher shared = SHARED.matcher(link);
		if (shared.matches() && !"e".equals(shared.group(1))) {
			// Without a tab number Google exports the first tab. Asking for gid=0 would fail on a form's sheet, whose
			// "Form responses 1" tab rarely has number 0.
			return "https://docs.google.com/spreadsheets/d/" + shared.group(1) + "/export?format=csv"
					+ (tab == null ? "" : "&gid=" + tab);
		}
		if (link.startsWith("https://forms.gle/") || link.startsWith("https://docs.google.com/forms/")) {
			throw ApiException.invalid("link", "This is the form link, not the sheet link");
		}
		throw ApiException.invalid("link", "Not a Google Sheets link");
	}

	private Fetched fetch(String url, boolean fresh) {
		Fetched cached = last;
		if (!fresh && cached != null && cached.url().equals(url) && cached.at().plus(FRESH).isAfter(Instant.now())) {
			return cached;
		}
		HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).GET().build();
		HttpResponse<InputStream> response;
		byte[] body;
		try {
			response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
			try (InputStream in = response.body()) {
				body = in.readNBytes(MAX_BYTES + 1);
			}
		}
		catch (IOException ex) {
			LOG.warn("Could not read the feedback sheet: {}", ex.toString());
			throw unavailable("Could not reach Google Sheets");
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
			throw unavailable("Could not reach Google Sheets");
		}
		String type = response.headers().firstValue("Content-Type").orElse("");
		// A sheet that is not shared answers with Google's sign-in page (HTML) or 401/403, not with CSV.
		if (response.statusCode() != 200 || !type.startsWith("text/csv")) {
			LOG.warn("Feedback sheet answered {} {}", response.statusCode(), type);
			if (response.statusCode() == 400 || response.statusCode() == 404) {
				throw unavailable("Sheet or tab not found");
			}
			throw unavailable("Sheet is not shared. Set it to \"Anyone with the link\"");
		}
		if (body.length > MAX_BYTES) {
			throw unavailable("The feedback sheet is larger than 5 MB");
		}
		List<List<String>> table = parse(new String(body, StandardCharsets.UTF_8));
		List<String> headers = table.isEmpty() ? List.of() : table.getFirst();
		List<List<String>> rows = table.size() < 2 ? List.of()
				: table.subList(1, table.size()).stream().filter(r -> r.stream().anyMatch(c -> !c.isBlank())).toList();
		Fetched sheet = new Fetched(url, Instant.now(), headers, rows);
		last = sheet;
		return sheet;
	}

	/** RFC 4180 CSV: quoted cells may hold commas, quotes ("") and line breaks. */
	static List<List<String>> parse(String csv) {
		List<List<String>> rows = new ArrayList<>();
		List<String> row = new ArrayList<>();
		StringBuilder cell = new StringBuilder();
		boolean quoted = false;
		int start = csv.startsWith("﻿") ? 1 : 0;
		for (int i = start; i < csv.length(); i++) {
			char c = csv.charAt(i);
			if (quoted) {
				if (c == '"' && i + 1 < csv.length() && csv.charAt(i + 1) == '"') {
					cell.append('"');
					i++;
				}
				else if (c == '"') {
					quoted = false;
				}
				else {
					cell.append(c);
				}
			}
			else if (c == '"') {
				quoted = true;
			}
			else if (c == ',') {
				row.add(cell.toString());
				cell.setLength(0);
			}
			else if (c == '\n' || c == '\r') {
				if (c == '\r' && i + 1 < csv.length() && csv.charAt(i + 1) == '\n') {
					i++;
				}
				row.add(cell.toString());
				cell.setLength(0);
				rows.add(row);
				row = new ArrayList<>();
			}
			else {
				cell.append(c);
			}
		}
		if (cell.length() > 0 || !row.isEmpty()) {
			row.add(cell.toString());
			rows.add(row);
		}
		return rows;
	}

	private String link() {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = :key")
			.param("key", SETTING)
			.query(String.class)
			.optional()
			.map(String::strip)
			.orElse("");
	}

	private static void requireAdmin(SessionUser me) {
		if (!isAdmin(me)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can change the feedback sheet", null);
		}
	}

	private static boolean isAdmin(SessionUser me) {
		return me != null && "ADMIN".equals(me.role());
	}

	private static ApiException unavailable(String message) {
		return new ApiException(HttpStatus.BAD_GATEWAY, message, null);
	}
}
