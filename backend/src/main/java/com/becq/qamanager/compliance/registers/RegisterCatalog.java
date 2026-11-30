package com.becq.qamanager.compliance.registers;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.ValidityStatus;

import org.springframework.stereotype.Component;

import static com.becq.qamanager.compliance.registers.Field.MODALITIES;
import static com.becq.qamanager.compliance.registers.Field.choice;
import static com.becq.qamanager.compliance.registers.Field.choices;
import static com.becq.qamanager.compliance.registers.Field.date;
import static com.becq.qamanager.compliance.registers.Field.decimal;
import static com.becq.qamanager.compliance.registers.Field.id;
import static com.becq.qamanager.compliance.registers.Field.text;

/** Every simple Compliance list, by the key used in /api/compliance/registers/{key}. */
@Component
public class RegisterCatalog {

	/** Controlled documents alert 30 days before review. */
	public static final int DOCUMENT_ALERT_DAYS = 30;

	private final Map<String, Register> registers = Map.of(
			// CO-07
			"nabl-scope", new Register("nabl-scope", "nabl_scope", List.of(
					choice("modality", "modality", true, MODALITIES),
					text("parameter", "parameter", true, 150),
					text("rangeText", "range_text", false, 150),
					text("method", "method", false, 200),
					text("remarks", "remarks", false, 500)),
					"t.modality, t.parameter", null, null),
			// CO-09
			"signatories", new Register("signatories", "signatory", List.of(
					text("name", "name", true, 120),
					text("qualification", "qualification", false, 120),
					text("designation", "designation", false, 120),
					choices("modalities", "modalities", true, MODALITIES),
					date("validFrom", "valid_from", true),
					text("remarks", "remarks", false, 500)),
					"t.name", null, null),
			// CO-10
			"pt-ilc", new Register("pt-ilc", "pt_ilc", List.of(
					text("scheme", "scheme", true, 150),
					text("roundNo", "round_no", false, 60),
					choice("modality", "modality", false, MODALITIES),
					text("parameter", "parameter", true, 150),
					date("participatedOn", "participated_on", true),
					decimal("zScore", "z_score", true),
					text("actionTaken", "action_taken", false, 1000),
					text("remarks", "remarks", false, 500)),
					"t.participated_on DESC", RegisterCatalog::checkPt, RegisterCatalog::derivePt),
			// CO-11
			"uncertainty", new Register("uncertainty", "uncertainty", List.of(
					choice("modality", "modality", false, MODALITIES),
					text("parameter", "parameter", true, 150),
					text("valueText", "value_text", true, 60),
					text("unit", "unit", false, 30),
					decimal("coverageK", "coverage_k", false),
					date("evaluatedOn", "evaluated_on", true),
					text("remarks", "remarks", false, 500)),
					"t.parameter", null, null),
			// CO-12 audits
			"audits", new Register("audits", "nabl_audit", List.of(
					choice("auditType", "audit_type", true, List.of("INTERNAL", "NABL", "MANAGEMENT_REVIEW")),
					date("auditDate", "audit_date", true),
					text("auditor", "auditor", true, 150),
					text("scopeText", "scope_text", false, 500),
					text("remarks", "remarks", false, 500)),
					"t.audit_date DESC", null, null),
			// CO-12 non-conformities with their CAPA
			"nonconformities", new Register("nonconformities", "nonconformity", List.of(
					id("auditId", "audit_id", false),
					text("clause", "clause", false, 30),
					text("description", "description", true, 1000),
					choice("severity", "severity", true, List.of("MAJOR", "MINOR", "OBSERVATION")),
					date("raisedOn", "raised_on", true),
					text("rootCause", "root_cause", false, 1000),
					text("correctiveAction", "corrective_action", false, 1000),
					text("responsible", "responsible", false, 120),
					date("targetDate", "target_date", false),
					choice("status", "status", true, List.of("OPEN", "CLOSED")),
					date("closedOn", "closed_on", false)),
					"t.status DESC, t.raised_on DESC", RegisterCatalog::checkNc, RegisterCatalog::deriveNc),
			// CO-13
			"documents", new Register("documents", "controlled_document", List.of(
					text("docNo", "doc_no", true, 40),
					text("title", "title", true, 200),
					text("version", "version", true, 20),
					date("issuedOn", "issued_on", true),
					date("reviewDue", "review_due", true),
					text("remarks", "remarks", false, 500)),
					"t.review_due", RegisterCatalog::checkDoc, RegisterCatalog::deriveDoc));

	public Register get(String key) {
		Register r = registers.get(key);
		if (r == null) {
			throw ComplianceException.notFound("List");
		}
		return r;
	}

	/* ---------- PT / ILC: |z| <= 2 satisfactory, 2 < |z| < 3 questionable, |z| >= 3 unsatisfactory ---------- */

	public static String ptResult(BigDecimal z) {
		BigDecimal a = z.abs();
		if (a.compareTo(BigDecimal.valueOf(2)) <= 0) {
			return "SATISFACTORY";
		}
		return a.compareTo(BigDecimal.valueOf(3)) < 0 ? "QUESTIONABLE" : "UNSATISFACTORY";
	}

	private static void checkPt(Map<String, Object> v) {
		if (!"SATISFACTORY".equals(ptResult((BigDecimal) v.get("zScore"))) && v.get("actionTaken") == null) {
			throw ComplianceException.invalid("actionTaken", "Enter the action taken for a z-score above 2");
		}
	}

	private static void derivePt(Map<String, Object> m, LocalDate today) {
		m.put("result", ptResult((BigDecimal) m.get("zScore")));
	}

	/* ---------- Non-conformity / CAPA ---------- */

	static void checkNc(Map<String, Object> v) {
		boolean closed = "CLOSED".equals(v.get("status"));
		if (closed && v.get("correctiveAction") == null) {
			throw ComplianceException.invalid("correctiveAction", "Enter the corrective action before closing");
		}
		if (closed && v.get("closedOn") == null) {
			throw ComplianceException.invalid("closedOn", "Enter the closing date");
		}
		if (!closed && v.get("closedOn") != null) {
			throw ComplianceException.invalid("closedOn", "Leave the closing date empty while the CAPA is open");
		}
		if (closed && ((LocalDate) v.get("closedOn")).isBefore((LocalDate) v.get("raisedOn"))) {
			throw ComplianceException.invalid("closedOn", "Closing date can't be before the date raised");
		}
	}

	private static void deriveNc(Map<String, Object> m, LocalDate today) {
		LocalDate target = (LocalDate) m.get("targetDate");
		m.put("overdue", "OPEN".equals(m.get("status")) && target != null && target.isBefore(today));
	}

	/* ---------- Controlled documents ---------- */

	private static void checkDoc(Map<String, Object> v) {
		if (((LocalDate) v.get("reviewDue")).isBefore((LocalDate) v.get("issuedOn"))) {
			throw ComplianceException.invalid("reviewDue", "Review date can't be before the issue date");
		}
	}

	private static void deriveDoc(Map<String, Object> m, LocalDate today) {
		LocalDate due = (LocalDate) m.get("reviewDue");
		m.put("status", ValidityStatus.of(due, today, DOCUMENT_ALERT_DAYS).name());
		m.put("daysLeft", ChronoUnit.DAYS.between(today, due));
	}
}
