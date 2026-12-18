package com.becq.qamanager.crm.client;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.becq.qamanager.crm.common.Checks;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Works out an imported client's city and state when the file leaves them out: from its PIN (or one written in the
 * address), else from the last city, district or state the address names. What the file or the client already has is
 * never changed, and a place in another state than the one given is not used. Nothing certain leaves the field blank.
 */
@Component
public class ClientPlaces {

	/** The district is null for a city that is not a district's name. */
	record Place(String city, String district, String state) {
	}

	/** A PIN in an address, also written "686 611", but not part of a longer number. */
	private static final Pattern PIN = Pattern.compile("(?<!\\d)([1-9]\\d{2})\\s?(\\d{3})(?!\\d)");

	/** After a place's name these make it a street or a bank: "Salem Main Road", "Punjab National Bank". */
	private static final Set<String> NOT_A_PLACE_BEFORE = Set.of("road", "rd", "street", "main", "highway", "bypass", "by", "bank",
			"national", "salai", "nagar", "layout", "cross");

	/** Districts that are also everyday words or people's names: only with their state written too. */
	private static final Set<String> EVERYDAY = Set.of("krishna", "anand", "sagar", "nadia", "narmada", "saran", "mandi", "basti", "samba",
			"tapi", "mon", "una", "mau", "dang", "diu", "dhar", "kota", "panna", "banka", "banda", "pali", "puri", "gaya", "mansa", "leh");

	/** Cities that are not a district's name, and other names of those that are: name → city, state. */
	private static final String[][] CITIES = { { "kochi", "Kochi", "Kerala" }, { "cochin", "Kochi", "Kerala" },
			{ "trivandrum", "Thiruvananthapuram", "Kerala" }, { "calicut", "Kozhikode", "Kerala" }, { "trichur", "Thrissur", "Kerala" },
			{ "quilon", "Kollam", "Kerala" }, { "alleppey", "Alappuzha", "Kerala" }, { "palghat", "Palakkad", "Kerala" },
			{ "cannanore", "Kannur", "Kerala" }, { "kasaragod", "Kasargod", "Kerala" }, { "bangalore", "Bengaluru", "Karnataka" },
			{ "mysore", "Mysuru", "Karnataka" }, { "mangalore", "Mangaluru", "Karnataka" }, { "mangaluru", "Mangaluru", "Karnataka" },
			{ "hubli", "Hubballi", "Karnataka" }, { "hubballi", "Hubballi", "Karnataka" }, { "belgaum", "Belagavi", "Karnataka" },
			{ "bellary", "Ballari", "Karnataka" }, { "shimoga", "Shivamogga", "Karnataka" }, { "tumkur", "Tumakuru", "Karnataka" },
			{ "gulbarga", "Kalaburagi", "Karnataka" }, { "madras", "Chennai", "Tamil Nadu" }, { "trichy", "Tiruchirappalli", "Tamil Nadu" },
			{ "tiruchy", "Tiruchirappalli", "Tamil Nadu" }, { "tiruchirapalli", "Tiruchirappalli", "Tamil Nadu" },
			{ "thoothukudi", "Thoothukudi", "Tamil Nadu" }, { "tanjore", "Thanjavur", "Tamil Nadu" },
			{ "kancheepuram", "Kanchipuram", "Tamil Nadu" }, { "ooty", "Ooty", "Tamil Nadu" }, { "nagercoil", "Nagercoil", "Tamil Nadu" },
			{ "tiruppur", "Tiruppur", "Tamil Nadu" }, { "tirupur", "Tiruppur", "Tamil Nadu" }, { "hosur", "Hosur", "Tamil Nadu" },
			{ "pollachi", "Pollachi", "Tamil Nadu" }, { "chengalpattu", "Chengalpattu", "Tamil Nadu" }, { "tenkasi", "Tenkasi", "Tamil Nadu" },
			{ "ranipet", "Ranipet", "Tamil Nadu" }, { "kallakurichi", "Kallakurichi", "Tamil Nadu" },
			{ "mayiladuthurai", "Mayiladuthurai", "Tamil Nadu" }, { "pondicherry", "Puducherry", "Puducherry" },
			{ "vijayawada", "Vijayawada", "Andhra Pradesh" }, { "tirupati", "Tirupati", "Andhra Pradesh" },
			{ "vizag", "Visakhapatnam", "Andhra Pradesh" }, { "secunderabad", "Secunderabad", "Telangana" },
			{ "navi mumbai", "Navi Mumbai", "Maharashtra" }, { "bombay", "Mumbai", "Maharashtra" }, { "poona", "Pune", "Maharashtra" },
			{ "calcutta", "Kolkata", "West Bengal" }, { "gurugram", "Gurugram", "Haryana" }, { "noida", "Noida", "Uttar Pradesh" } };

	private final JdbcClient jdbc;

	public ClientPlaces(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** The names to look for, read once for a whole file. */
	Finder open() {
		Map<String, List<Place>> byName = new HashMap<>();
		jdbc.sql("SELECT DISTINCT district, state FROM pin_code").query((rs, n) -> {
			String district = rs.getString("district");
			add(byName, words(district), new Place(district, district, rs.getString("state")));
			return null;
		}).list();
		for (String[] city : CITIES) {
			add(byName, city[0], new Place(city[1], null, city[2]));
		}
		return new Finder(byName);
	}

	private static void add(Map<String, List<Place>> byName, String name, Place place) {
		byName.computeIfAbsent(name, k -> new ArrayList<>()).add(place);
	}

	/** Lower case words with one space between them. */
	private static String words(String text) {
		return text.toLowerCase(Locale.ROOT).replace("&", " and ").replaceAll("[^\\p{L}]+", " ").strip();
	}

	final class Finder {

		private final Map<String, List<Place>> byName;

		private Finder(Map<String, List<Place>> byName) {
			this.byName = byName;
		}

		/** The form with its blank city, district and state filled in, as far as its PIN and address tell them. */
		ClientForm fill(ClientForm form) {
			String city = Checks.blankToNull(form.city());
			String state = Checks.blankToNull(form.state());
			if (city != null && state != null) {
				return form;
			}
			String given = null;
			if (state != null) {
				given = IndianStates.byName(state).map(IndianStates.State::name).orElse(null);
				if (given == null) {
					return form; // refused later, with the reason
				}
			}
			else if (form.gstin() != null && form.gstin().strip().length() >= 2) {
				given = IndianStates.nameOf(form.gstin().strip().substring(0, 2)).orElse(null);
			}
			// A city the file does have tells the state, as the last word of the address.
			String text = (form.address() == null ? "" : form.address()) + (city == null ? "" : ", " + city);
			Place place = find(form.pin(), text, given);
			if (place == null) {
				return form;
			}
			String district = Checks.blankToNull(form.district()) != null ? form.district() : place.district();
			return new ClientForm(form.name(), form.type(), form.phone(), form.email(), form.address(),
					city != null ? city : place.city(), district, state != null ? state : place.state(), form.pin(), form.gstin(),
					form.eloraInstituteId(), form.rsoName(), form.rsoApprovalNo(), form.nabhStatus(), form.nabhNo(),
					form.nabhValidUntil(), form.nabhNextAssessment(), form.contacts(), form.extra());
		}

		/** The place, with a null city when only the state is known; null when nothing is. */
		private Place find(String pin, String address, String given) {
			String[] words = words(address).split(" ");
			String state = given != null ? given : lastState(words);
			Place byPin = byPin(pin);
			Matcher m = PIN.matcher(address);
			while (byPin == null && m.find()) {
				byPin = byPin(m.group(1) + m.group(2));
			}
			if (byPin != null && (state == null || state.equals(byPin.state()))) {
				return byPin;
			}
			Place named = lastPlace(words, state);
			return named != null ? named : state == null ? null : new Place(null, null, state);
		}

		private Place byPin(String pin) {
			return pin == null ? null : jdbc.sql("SELECT district, state FROM pin_code WHERE pin = :pin ORDER BY office LIMIT 1")
				.param("pin", pin.strip())
				.query((rs, n) -> new Place(rs.getString("district"), rs.getString("district"), rs.getString("state")))
				.optional()
				.orElse(null);
		}

		private static String lastState(String[] words) {
			for (int end = words.length; end > 0; end--) {
				for (int size = Math.min(8, end); size > 0; size--) {
					String name = String.join(" ", List.of(words).subList(end - size, end));
					// Full names only: "up", "mp" and "or" are words in an address.
					if (name.length() > 2 && !streetOrBank(words, end)) {
						var state = IndianStates.byName(name);
						if (state.isPresent()) {
							return state.get().name();
						}
					}
				}
			}
			return null;
		}

		/** The last place named, the longest name first: "Navi Mumbai" before "Mumbai". */
		private Place lastPlace(String[] words, String state) {
			for (int end = words.length; end > 0; end--) {
				if (streetOrBank(words, end)) {
					continue;
				}
				for (int size = Math.min(4, end); size > 0; size--) {
					String name = String.join(" ", List.of(words).subList(end - size, end));
					List<Place> places = byName.getOrDefault(name, List.of());
					if (state != null) {
						places = places.stream().filter(p -> p.state().equals(state)).toList();
					}
					else if (EVERYDAY.contains(name)) {
						places = List.of();
					}
					if (places.size() == 1) {
						return places.getFirst();
					}
				}
			}
			return null;
		}

		private static boolean streetOrBank(String[] words, int end) {
			return end < words.length && NOT_A_PLACE_BEFORE.contains(words[end]);
		}
	}
}
