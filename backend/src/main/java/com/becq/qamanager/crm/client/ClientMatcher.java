package com.becq.qamanager.crm.client;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Registered clients that may be the one a new entry or an import row means. Never decides by itself: it lists them
 * with the reasons, and a person says whether it is the same client.
 *
 * <ul>
 * <li>Same eLORA ID, or same GSTIN: the same client whatever the name says (strong).</li>
 * <li>A name alike once the common words are dropped ("K.G. Hospitals" / "KG Hospital", "KGH" / "K G Hospital") in the
 * same PIN, district or city.</li>
 * </ul>
 */
@Service
public class ClientMatcher {

	/** Words that say what kind of place it is or its legal form, not which one: left out when names are compared. */
	private static final Set<String> COMMON = Set.of("hospital", "hospitals", "clinic", "clinics", "pvt", "private", "ltd",
			"limited", "dr", "drs", "the", "and", "centre", "center", "care", "health", "healthcare", "medical", "llp", "co",
			"multispeciality", "speciality", "specialty", "nursing", "home", "of", "sri", "shri", "sree");

	/** What the entry has; any may be blank. */
	public record Entry(String name, String city, String district, String pin, String gstin, String elora) {
	}

	private final JdbcClient jdbc;

	public ClientMatcher(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	static List<String> words(String name) {
		String plain = name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
		return plain.isEmpty() ? List.of() : Arrays.asList(plain.split(" "));
	}

	/** The telling part of a name, without spaces: "K.G. Hospitals Pvt Ltd" → "kg". */
	static String core(String name) {
		String core = words(name).stream().filter(w -> !COMMON.contains(w)).collect(Collectors.joining());
		return core.isEmpty() ? String.join("", words(name)) : core;
	}

	/** First letters of every word: "K G Hospital" → "kgh". */
	static String initials(String name) {
		return words(name).stream().map(w -> w.substring(0, 1)).collect(Collectors.joining());
	}

	private static Set<String> trigrams(String text) {
		String padded = "  " + text + " ";
		Set<String> grams = new HashSet<>();
		for (int i = 0; i + 3 <= padded.length(); i++) {
			grams.add(padded.substring(i, i + 3));
		}
		return grams;
	}

	/** How alike two names are, 0 to 100, after the common words are dropped. */
	static int alike(String a, String b) {
		String x = core(a);
		String y = core(b);
		if (x.isEmpty() || y.isEmpty()) {
			return 0;
		}
		if (x.equals(y)) {
			return 100;
		}
		String plainA = String.join("", words(a));
		String plainB = String.join("", words(b));
		if ((initials(a).length() >= 2 && initials(a).equals(plainB)) || (initials(b).length() >= 2 && initials(b).equals(plainA))) {
			return 90;
		}
		Set<String> ga = trigrams(x);
		Set<String> gb = trigrams(y);
		Set<String> both = new HashSet<>(ga);
		both.retainAll(gb);
		Set<String> any = new HashSet<>(ga);
		any.addAll(gb);
		int grams = (int) Math.round(100.0 * both.size() / any.size());
		// A letter left out or swapped ("Ramakrisna") costs one edit.
		int edits = (int) Math.round(100.0 * (1 - (double) distance(x, y) / Math.max(x.length(), y.length())));
		return Math.max(grams, edits);
	}

	/** Levenshtein distance: the letters to add, drop or change to turn one into the other. */
	static int distance(String a, String b) {
		int[] row = new int[b.length() + 1];
		for (int j = 0; j <= b.length(); j++) {
			row[j] = j;
		}
		for (int i = 1; i <= a.length(); i++) {
			int diagonal = row[0];
			row[0] = i;
			for (int j = 1; j <= b.length(); j++) {
				int above = row[j];
				row[j] = Math.min(Math.min(row[j] + 1, row[j - 1] + 1), diagonal + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
				diagonal = above;
			}
		}
		return row[b.length()];
	}

	/** Names at least this alike, in the same place, are asked about. */
	static final int ALIKE = 70;

	private static String low(String s) {
		return s == null ? "" : s.strip().toLowerCase(Locale.ROOT);
	}

	/**
	 * @param exceptId a client to leave out (the one being edited), or 0
	 * @return the clients it may be, the strongest first, each with {@code reasons} and {@code sure} (same eLORA or GSTIN)
	 */
	public List<Map<String, Object>> find(Entry e, long exceptId) {
		String elora = low(e.elora());
		String gstin = low(e.gstin());
		String pin = low(e.pin());
		String district = low(e.district());
		String city = low(e.city());
		if (low(e.name()).length() < 3 && elora.isEmpty() && gstin.isEmpty()) {
			return List.of();
		}
		List<Map<String, Object>> found = new ArrayList<>();
		jdbc.sql("""
				SELECT id, serial_no, client_code, name, city, district, pin, gstin, elora_institute_id, phone, active
				FROM client
				WHERE id <> :except
				  AND ((:elora <> '' AND lower(elora_institute_id) = :elora)
				    OR (:gstin <> '' AND lower(gstin) = :gstin)
				    OR (:pin <> '' AND pin = :pin)
				    OR (:district <> '' AND lower(district) = :district)
				    OR (:city <> '' AND lower(city) = :city))
				ORDER BY serial_no
				LIMIT 2000""")
			.param("except", exceptId)
			.param("elora", elora).param("gstin", gstin).param("pin", pin).param("district", district).param("city", city)
			.query(rs -> {
				List<String> reasons = new ArrayList<>();
				boolean sure = false;
				if (!elora.isEmpty() && elora.equals(low(rs.getString("elora_institute_id")))) {
					reasons.add("Same eLORA ID");
					sure = true;
				}
				if (!gstin.isEmpty() && gstin.equals(low(rs.getString("gstin")))) {
					reasons.add("Same GSTIN");
					sure = true;
				}
				int alike = alike(e.name(), rs.getString("name"));
				boolean samePlace = false;
				if (!pin.isEmpty() && pin.equals(low(rs.getString("pin")))) {
					reasons.add("Same PIN");
					samePlace = true;
				}
				else if (!district.isEmpty() && district.equals(low(rs.getString("district")))) {
					reasons.add("Same district");
					samePlace = true;
				}
				else if (!city.isEmpty() && city.equals(low(rs.getString("city")))) {
					reasons.add("Same city");
					samePlace = true;
				}
				if (!sure && !(samePlace && alike >= ALIKE)) {
					return;
				}
				if (alike >= ALIKE) {
					reasons.add(0, alike == 100 ? "Same name" : "Name " + alike + "% alike");
				}
				Map<String, Object> c = new LinkedHashMap<>();
				c.put("id", rs.getLong("id"));
				c.put("serialNo", rs.getInt("serial_no"));
				c.put("clientCode", rs.getString("client_code"));
				c.put("name", rs.getString("name"));
				c.put("city", rs.getString("city"));
				c.put("district", rs.getString("district"));
				c.put("pin", rs.getString("pin"));
				c.put("gstin", rs.getString("gstin"));
				c.put("eloraInstituteId", rs.getString("elora_institute_id"));
				c.put("phone", rs.getString("phone"));
				c.put("active", rs.getBoolean("active"));
				c.put("reasons", reasons);
				c.put("sure", sure);
				c.put("alike", alike);
				found.add(c);
			});
		found.sort((a, b) -> Boolean.compare((boolean) b.get("sure"), (boolean) a.get("sure")) != 0
				? Boolean.compare((boolean) b.get("sure"), (boolean) a.get("sure"))
				: Integer.compare((int) b.get("alike"), (int) a.get("alike")));
		return found.size() > 5 ? found.subList(0, 5) : found;
	}
}
