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

	public static Optional<State> byName(String name) {
		return NAME_BY_CODE.entrySet().stream()
			.filter(e -> e.getValue().equalsIgnoreCase(name.strip()))
			.map(e -> new State(e.getKey(), e.getValue()))
			.findFirst();
	}

	public static Optional<String> nameOf(String code) {
		return Optional.ofNullable(NAME_BY_CODE.get(code));
	}
}
