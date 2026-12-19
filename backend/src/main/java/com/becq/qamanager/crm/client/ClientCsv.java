package com.becq.qamanager.crm.client;

import java.util.List;
import java.util.Map;

/** CSV that Excel opens correctly: UTF-8 BOM, quoted cells, and no cell that Excel would run as a formula. */
final class ClientCsv {

	private static final String BOM = "\uFEFF";
	private static final String[][] COLUMNS = { { "serialNo", "S.No" }, { "clientCode", "Client code" }, { "srfNo", "SRF no." }, { "name", "Name" }, { "type", "Type" },
			{ "city", "City" }, { "district", "District" }, { "state", "State" }, { "pin", "PIN" }, { "phone", "Phone" },
			{ "email", "Email" }, { "gstin", "GSTIN" }, { "eloraInstituteId", "eLORA ID" }, { "rsoName", "Licensee" },
			{ "contactName", "Contact person" }, { "contactPhone", "Contact mobile" }, { "contactEmail", "Contact email" },
			{ "nabhStatus", "NABH status" },
			{ "machines", "Machines" }, { "earliestDue", "Earliest QA due" }, { "health", "QA health" },
			{ "active", "Active" } };

	private ClientCsv() {
	}

	/** @param extra the office's own columns, after ours */
	static String write(List<Map<String, Object>> rows, List<String> extra) {
		StringBuilder csv = new StringBuilder(BOM);
		for (int i = 0; i < COLUMNS.length; i++) {
			csv.append(i == 0 ? "" : ",").append(cell(COLUMNS[i][1]));
		}
		extra.forEach(label -> csv.append(",").append(cell(label)));
		csv.append("\r\n");
		for (Map<String, Object> row : rows) {
			for (int i = 0; i < COLUMNS.length; i++) {
				csv.append(i == 0 ? "" : ",").append(cell(row.get(COLUMNS[i][0])));
			}
			Map<?, ?> own = (Map<?, ?>) row.get("extra");
			extra.forEach(label -> csv.append(",").append(cell(own.get(label))));
			csv.append("\r\n");
		}
		return csv.toString();
	}

	static String cell(Object value) {
		String text = value == null ? "" : value.toString();
		// A phone number such as +91 98430 12345 is not a formula, and an apostrophe would show in Excel.
		boolean phone = text.matches("\\+[0-9][0-9 -]*");
		if (!text.isEmpty() && !phone && "=+-@\t\r".indexOf(text.charAt(0)) >= 0) {
			text = "'" + text;
		}
		return "\"" + text.replace("\"", "\"\"") + "\"";
	}
}
