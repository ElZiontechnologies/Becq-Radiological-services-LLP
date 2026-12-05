package com.becq.qamanager.crm.client;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/** GST state codes. The first two digits of a GSTIN are the state code. */
public final class IndianStates {

	private static final Map<String, String> NAME_BY_CODE = new LinkedHashMap<>();

	static {
		String[] states = { "01", "Jammu and Kashmir", "02", "Himachal Pradesh", "03", "Punjab", "04", "Chandigarh",
				"05", "Uttarakhand", "06", "Haryana", "07", "Delhi", "08", "Rajasthan", "09", "Uttar Pradesh",
				"10", "Bihar", "11", "Sikkim", "12", "Arunachal Pradesh", "13", "Nagaland", "14", "Manipur",
				"15", "Mizoram", "16", "Tripura", "17", "Meghalaya", "18", "Assam", "19", "West Bengal",
				"20", "Jharkhand", "21", "Odisha", "22", "Chhattisgarh", "23", "Madhya Pradesh", "24", "Gujarat",
				"26", "Dadra and Nagar Haveli and Daman and Diu", "27", "Maharashtra", "29", "Karnataka", "30", "Goa",
				"31", "Lakshadweep", "32", "Kerala", "33", "Tamil Nadu", "34", "Puducherry",
				"35", "Andaman and Nicobar Islands", "36", "Telangana", "37", "Andhra Pradesh", "38", "Ladakh" };
		for (int i = 0; i < states.length; i += 2) {
			NAME_BY_CODE.put(states[i], states[i + 1]);
		}
	}

	public record State(String code, String name) {
	}

	private IndianStates() {
	}

	/** Old names and short forms sheets use, written as {@link #plain} gives them → state code. */
	private static final Map<String, String> CODE_BY_OTHER_NAME = Map.ofEntries(Map.entry("tn", "33"), Map.entry("tamilnadu", "33"),
			Map.entry("pondicherry", "34"), Map.entry("pondy", "34"), Map.entry("py", "34"), Map.entry("orissa", "21"),
			Map.entry("od", "21"), Map.entry("kl", "32"), Map.entry("ka", "29"), Map.entry("ap", "37"), Map.entry("ts", "36"),
			Map.entry("tg", "36"), Map.entry("mh", "27"), Map.entry("dl", "07"), Map.entry("newdelhi", "07"), Map.entry("nctofdelhi", "07"),
			Map.entry("up", "09"), Map.entry("wb", "19"), Map.entry("gj", "24"), Map.entry("rj", "08"), Map.entry("mp", "23"),
			Map.entry("hp", "02"), Map.entry("jk", "01"), Map.entry("jandk", "01"), Map.entry("uk", "05"), Map.entry("uttaranchal", "05"), Map.entry("cg", "22"),
			Map.entry("chattisgarh", "22"), Map.entry("chhatisgarh", "22"), Map.entry("andaman", "35"), Map.entry("andamanandnicobar", "35"),
			Map.entry("dadraandnagarhaveli", "26"), Map.entry("damananddiu", "26"));

	/** "Tamil Nadu" as typed, then any spelling a sheet uses: "TAMILNADU", "Tamil Nadu.", "TN", "Pondicherry", "J&K". */
	public static Optional<State> byName(String name) {
		String typed = name.strip();
		String plain = plain(typed);
		return NAME_BY_CODE.entrySet().stream()
			.filter(e -> e.getValue().equalsIgnoreCase(typed) || plain(e.getValue()).equals(plain))
			.map(e -> new State(e.getKey(), e.getValue()))
			.findFirst()
			.or(() -> Optional.ofNullable(CODE_BY_OTHER_NAME.get(plain)).map(code -> new State(code, NAME_BY_CODE.get(code))));
	}

	/** Lower case letters only, "and" for "&": "Jammu & Kashmir" → "jammuandkashmir". */
	private static String plain(String text) {
		return text.toLowerCase(java.util.Locale.ROOT).replace("&", "and").replaceAll("[^a-z]", "");
	}

	public static Optional<String> nameOf(String code) {
		return Optional.ofNullable(NAME_BY_CODE.get(code));
	}
}
