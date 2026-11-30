package com.becq.qamanager.compliance.registers;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.compliance.common.ComplianceException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RegisterRulesTest {

	private final RegisterCatalog catalog = new RegisterCatalog();

	@Test
	void ptResultBands() {
		assertThat(RegisterCatalog.ptResult(new BigDecimal("1.99"))).isEqualTo("SATISFACTORY");
		assertThat(RegisterCatalog.ptResult(new BigDecimal("-2.00"))).isEqualTo("SATISFACTORY");
		assertThat(RegisterCatalog.ptResult(new BigDecimal("2.50"))).isEqualTo("QUESTIONABLE");
		assertThat(RegisterCatalog.ptResult(new BigDecimal("-3.00"))).isEqualTo("UNSATISFACTORY");
	}

	@Test
	void ptAboveTwoNeedsAction() {
		Map<String, String> p = pt("3.4", null);
		assertField(() -> RegisterService.parse(catalog.get("pt-ilc"), p), "actionTaken");
		RegisterService.parse(catalog.get("pt-ilc"), pt("3.4", "Meter recalibrated"));
		RegisterService.parse(catalog.get("pt-ilc"), pt("1.2", null));
	}

	@Test
	void capaCantCloseWithoutActionAndDate() {
		Register r = catalog.get("nonconformities");
		assertField(() -> RegisterService.parse(r, nc("CLOSED", null, "2026-12-01")), "correctiveAction");
		assertField(() -> RegisterService.parse(r, nc("CLOSED", "Retrained staff", null)), "closedOn");
		assertField(() -> RegisterService.parse(r, nc("OPEN", null, "2026-12-01")), "closedOn");
		assertField(() -> RegisterService.parse(r, nc("CLOSED", "Fix", "2026-10-01")), "closedOn");
		Map<String, Object> ok = RegisterService.parse(r, nc("CLOSED", "Retrained staff", "2026-12-01"));
		assertThat(ok.get("closedOn")).isEqualTo(LocalDate.of(2026, 12, 1));
	}

	@Test
	void fieldChecks() {
		Register scope = catalog.get("nabl-scope");
		assertField(() -> RegisterService.parse(scope, Map.of("modality", "CT", "parameter", "kVp")), "modality");
		assertField(() -> RegisterService.parse(scope, Map.of("modality", "C_ARM", "parameter", " ")), "parameter");
		Register sig = catalog.get("signatories");
		Map<String, Object> v = RegisterService.parse(sig,
				Map.of("name", "A", "modalities", "C_ARM, IOPA,C_ARM", "validFrom", "2025-01-01"));
		assertThat(v.get("modalities")).isEqualTo(List.of("C_ARM", "IOPA"));
		assertField(() -> RegisterService.parse(sig, Map.of("name", "A", "modalities", "", "validFrom", "2025-01-01")),
				"modalities");
		assertField(() -> RegisterService.parse(sig, Map.of("name", "A", "modalities", "IOPA", "validFrom", "1-1-2025")),
				"validFrom");
	}

	@Test
	void documentReviewAfterIssue() {
		Register d = catalog.get("documents");
		assertField(() -> RegisterService.parse(d, Map.of("docNo", "QM-01", "title", "Quality Manual", "version", "2",
				"issuedOn", "2026-01-01", "reviewDue", "2025-12-31")), "reviewDue");
	}

	private static Map<String, String> pt(String z, String action) {
		Map<String, String> m = new HashMap<>(Map.of("scheme", "BARC ILC", "parameter", "kVp",
				"participatedOn", "2026-05-01", "zScore", z));
		if (action != null) {
			m.put("actionTaken", action);
		}
		return m;
	}

	private static Map<String, String> nc(String status, String action, String closedOn) {
		Map<String, String> m = new HashMap<>(Map.of("description", "Calibration record missing", "severity", "MINOR",
				"raisedOn", "2026-11-01", "status", status));
		if (action != null) {
			m.put("correctiveAction", action);
		}
		if (closedOn != null) {
			m.put("closedOn", closedOn);
		}
		return m;
	}

	private static void assertField(Runnable r, String field) {
		assertThatThrownBy(r::run)
			.isInstanceOfSatisfying(ComplianceException.class, ex -> assertThat(ex.field()).isEqualTo(field));
	}
}
