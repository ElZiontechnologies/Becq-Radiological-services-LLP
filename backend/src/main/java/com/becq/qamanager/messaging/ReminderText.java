package com.becq.qamanager.messaging;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Fills a reminder template's {placeholders} for one machine. */
final class ReminderText {

	/** The placeholders a template may use, with what they become. */
	static final Map<String, String> PLACEHOLDERS = new LinkedHashMap<>();
	static {
		PLACEHOLDERS.put("contact", "Contact person, or the institute when there is none");
		PLACEHOLDERS.put("institute", "Institute name");
		PLACEHOLDERS.put("machine", "Equipment type, e.g. Fixed radiography");
		PLACEHOLDERS.put("serial", "Serial no.");
		PLACEHOLDERS.put("ulr", "Last report's ULR no.");
		PLACEHOLDERS.put("requestNo", "SRF / request no.");
		PLACEHOLDERS.put("dueDate", "Next QA due date");
		PLACEHOLDERS.put("daysLeft", "Days left until it is due");
		PLACEHOLDERS.put("dueText", "\"is due on 12 Jan 2027\" or \"was due on 12 Jan 2027\"");
	}

	private static final Map<String, String> MODALITY = Map.of("FIXED_RADIOGRAPHY", "Fixed radiography",
			"MOBILE_PORTABLE_RADIOGRAPHY", "Mobile / portable radiography", "C_ARM", "C-Arm", "CATH_LAB", "Cath lab",
			"MAMMOGRAPHY", "Mammography", "IOPA", "IOPA (intra-oral)", "OPG", "OPG", "CBCT", "CBCT", "BMD", "BMD (DEXA)");
	private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH);
	private static final Pattern FIELD = Pattern.compile("\\{([a-zA-Z]+)}");

	private ReminderText() {
	}

	/** One machine's values: its client, the contact a reminder goes to, and its latest report. */
	record Row(long equipmentId, String institute, String contactName, String phone, String email, String modality,
			String serial, String ulr, String requestNo, LocalDate dueDate) {
	}

	static Map<String, String> values(Row row, LocalDate today) {
		Map<String, String> v = new LinkedHashMap<>();
		v.put("contact", blank(row.contactName()) ? row.institute() : row.contactName());
		v.put("institute", row.institute());
		v.put("machine", MODALITY.getOrDefault(row.modality(), "machine"));
		v.put("serial", nz(row.serial()));
		v.put("ulr", blank(row.ulr()) ? "–" : row.ulr());
		v.put("requestNo", nz(row.requestNo()));
		v.put("dueDate", row.dueDate() == null ? "–" : DATE.format(row.dueDate()));
		v.put("daysLeft", row.dueDate() == null ? "–" : String.valueOf(java.time.temporal.ChronoUnit.DAYS.between(today, row.dueDate())));
		v.put("dueText", row.dueDate() == null ? "is due"
				: (row.dueDate().isBefore(today) ? "was due on " : "is due on ") + DATE.format(row.dueDate()));
		return v;
	}

	/** The template with each known {placeholder} replaced; unknown ones are left as typed so the mistake shows. */
	static String fill(String template, Map<String, String> values) {
		Matcher m = FIELD.matcher(template);
		StringBuilder out = new StringBuilder();
		while (m.find()) {
			String value = values.get(m.group(1));
			m.appendReplacement(out, Matcher.quoteReplacement(value != null ? value : m.group()));
		}
		m.appendTail(out);
		return out.toString();
	}

	private static boolean blank(String s) {
		return s == null || s.isBlank();
	}

	private static String nz(String s) {
		return s == null ? "" : s;
	}
}
