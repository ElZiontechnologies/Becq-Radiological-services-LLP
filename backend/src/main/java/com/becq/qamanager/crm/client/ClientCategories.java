package com.becq.qamanager.crm.client;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The category a client's name suggests ("Smile Dental Care" → Dental), from words the office keeps in Settings. The
 * category with the lowest priority number that has one of its words in the name wins; words match whole words only, so
 * "Hospitality" is not a hospital. A category fills the client type it points to; one that points to none is a type
 * that does not exist yet, and is never made by itself.
 */
@Service
public class ClientCategories {

	/** What the name suggests. {@code folderCode} is null when the category has no client type yet. */
	public record Suggestion(long categoryId, String category, String folderCode, String folderName, String word) {
	}

	public record Rule(long categoryId, String category, String folderCode, String folderName, String word) {
	}

	private final JdbcClient jdbc;

	public ClientCategories(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Lower case, every run of other characters one space, with a space at each end: " k g dental care ". */
	static String words(String text) {
		String plain = text == null ? "" : text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
		return " " + plain + " ";
	}

	/** The suggestion for a name, or null when no word fits (the user is asked). */
	public Suggestion suggest(String name) {
		return suggest(name, rules());
	}

	/** For many names at once (an import): read the rules once, pass them to {@link #suggest(String, List)}. */
	public List<Rule> rules() {
		return jdbc.sql("""
				SELECT c.id, c.name, f.code, f.name AS folder_name, w.word
				FROM client_category c
				JOIN client_category_word w ON w.category_id = c.id
				LEFT JOIN client_folder f ON f.code = c.folder_code
				ORDER BY c.priority, c.id, length(w.word) DESC, w.id""")
			.query((rs, n) -> new Rule(rs.getLong("id"), rs.getString("name"), rs.getString("code"),
					rs.getString("folder_name"), rs.getString("word")))
			.list();
	}

	public static Suggestion suggest(String name, List<Rule> rules) {
		String text = words(name);
		if (text.isBlank()) {
			return null;
		}
		for (Rule rule : rules) {
			String word = words(rule.word());
			if (!word.isBlank() && text.contains(word)) {
				return new Suggestion(rule.categoryId(), rule.category(), rule.folderCode(), rule.folderName(), rule.word());
			}
		}
		return null;
	}

	/* ---------- Settings ---------- */

	/** Every category in priority order, with its words and the client type it fills. */
	public List<Map<String, Object>> list() {
		Map<Long, Map<String, Object>> byId = new LinkedHashMap<>();
		jdbc.sql("""
				SELECT c.id, c.name, c.priority, f.code, f.name AS folder_name
				FROM client_category c LEFT JOIN client_folder f ON f.code = c.folder_code
				ORDER BY c.priority, c.id""")
			.query(rs -> {
				Map<String, Object> row = new LinkedHashMap<>();
				row.put("id", rs.getLong("id"));
				row.put("name", rs.getString("name"));
				row.put("priority", rs.getInt("priority"));
				row.put("folderCode", rs.getString("code"));
				row.put("folderName", rs.getString("folder_name"));
				row.put("words", new ArrayList<String>());
				byId.put(rs.getLong("id"), row);
			});
		jdbc.sql("SELECT category_id, word FROM client_category_word ORDER BY id").query(rs -> {
			@SuppressWarnings("unchecked")
			List<String> words = (List<String>) byId.get(rs.getLong("category_id")).get("words");
			words.add(rs.getString("word"));
		});
		return new ArrayList<>(byId.values());
	}

	/** An administrator changes a category's words and the client type it fills (blank: none yet). */
	@Transactional
	public void update(long id, String folderCode, List<String> words, SessionUser user) {
		requireAdmin(user);
		if (jdbc.sql("SELECT count(*) FROM client_category WHERE id = :id").param("id", id).query(Integer.class).single() == 0) {
			throw ApiException.invalid("id", "Category not found");
		}
		String folder = folderCode == null || folderCode.isBlank() ? null : folderCode;
		if (folder != null && jdbc.sql("SELECT count(*) FROM client_folder WHERE code = :code").param("code", folder)
			.query(Integer.class).single() == 0) {
			throw ApiException.invalid("folderCode", "Choose a type that exists");
		}
		Set<String> clean = new LinkedHashSet<>();
		for (String word : words == null ? List.<String>of() : words) {
			String w = words(word).trim();
			if (w.length() > 60) {
				throw ApiException.invalid("words", "Keep each word under 61 characters");
			}
			if (!w.isEmpty()) {
				clean.add(w);
			}
		}
		if (clean.isEmpty()) {
			throw ApiException.invalid("words", "Give at least one word");
		}
		List<String> taken = jdbc.sql("""
				SELECT w.word || ' (' || c.name || ')'
				FROM client_category_word w JOIN client_category c ON c.id = w.category_id
				WHERE w.category_id <> :id AND lower(w.word) IN (:words)""")
			.param("id", id)
			.param("words", clean)
			.query(String.class)
			.list();
		if (!taken.isEmpty()) {
			throw ApiException.invalid("words", "Already used by another category: " + String.join(", ", taken));
		}
		jdbc.sql("UPDATE client_category SET folder_code = :folder WHERE id = :id").param("folder", folder).param("id", id)
			.update();
		jdbc.sql("DELETE FROM client_category_word WHERE category_id = :id").param("id", id).update();
		clean.forEach(w -> jdbc.sql("INSERT INTO client_category_word (category_id, word) VALUES (:id, :word)")
			.param("id", id)
			.param("word", w)
			.update());
	}

	/** The Type a category fills from now on (an approved New category card). */
	@Transactional
	public void fill(long categoryId, String folderCode) {
		jdbc.sql("UPDATE client_category SET folder_code = :folder WHERE id = :id").param("folder", folderCode)
			.param("id", categoryId).update();
	}

	static void requireAdmin(SessionUser user) {
		if (!"ADMIN".equals(user.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can change the categories", null);
		}
	}
}
