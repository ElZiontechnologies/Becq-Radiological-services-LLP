package com.becq.qamanager.settings;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import java.util.List;
import java.util.Optional;

import com.becq.qamanager.settings.ModuleAccessInterceptor.Requirement;

import org.junit.jupiter.api.Test;

import static com.becq.qamanager.settings.AppModule.ACCOUNTS;
import static com.becq.qamanager.settings.AppModule.CLIENT;
import static com.becq.qamanager.settings.AppModule.CLIENT_FEEDBACK;
import static com.becq.qamanager.settings.AppModule.COMPLIANCE;
import static com.becq.qamanager.settings.AppModule.CREDENTIAL_MANAGER;
import static com.becq.qamanager.settings.AppModule.QA_TESTING;
import static com.becq.qamanager.settings.AppModule.REPORTS;
import static com.becq.qamanager.settings.AppModule.SRF;
import static com.becq.qamanager.settings.AppModule.STAFF;
import static com.becq.qamanager.settings.PermissionAction.APPROVE;
import static com.becq.qamanager.settings.PermissionAction.CREATE;
import static com.becq.qamanager.settings.PermissionAction.DELETE;
import static com.becq.qamanager.settings.PermissionAction.EXPORT;
import static com.becq.qamanager.settings.PermissionAction.UPDATE;
import static com.becq.qamanager.settings.PermissionAction.VIEW;

class ModuleAccessInterceptorTest {

	private static Optional<Requirement> req(String method, String path) {
		return ModuleAccessInterceptor.required(method, path);
	}

	private static PermissionAction action(String method, String path) {
		return req(method, path).orElseThrow().action();
	}

	@Test
	void readsNeedView() {
		assertThat(req("GET", "/api/accounts/invoices")).contains(new Requirement(EnumSet.of(ACCOUNTS), VIEW));
		assertThat(req("HEAD", "/api/feedback")).contains(new Requirement(EnumSet.of(CLIENT_FEEDBACK), VIEW));
		assertThat(req("GET", "/api/reports/7")).contains(new Requirement(EnumSet.of(QA_TESTING, REPORTS), VIEW));
		assertThat(req("GET", "/api/files/3")).contains(new Requirement(EnumSet.of(COMPLIANCE), VIEW));
	}

	@Test
	void postToACollectionCreates() {
		assertThat(req("POST", "/api/reports")).contains(new Requirement(EnumSet.of(QA_TESTING, REPORTS), CREATE));
		assertThat(req("POST", "/api/vault/credentials")).contains(new Requirement(EnumSet.of(CREDENTIAL_MANAGER), CREATE));
		assertThat(action("POST", "/api/accounts/invoices")).isEqualTo(CREATE);
		assertThat(action("POST", "/api/compliance/aerb/authorisations")).isEqualTo(CREATE);
		assertThat(action("POST", "/api/clients/import")).isEqualTo(CREATE);
	}

	@Test
	void postToARecordAndPutOrPatchUpdate() {
		assertThat(action("PUT", "/api/reports/7")).isEqualTo(UPDATE);
		assertThat(action("PATCH", "/api/accounts/invoices/3")).isEqualTo(UPDATE);
		assertThat(action("POST", "/api/reports/7/submit")).isEqualTo(UPDATE);
		assertThat(action("POST", "/api/accounts/invoices/12/receipts")).isEqualTo(UPDATE);
		assertThat(req("POST", "/api/srf/5/send")).contains(new Requirement(EnumSet.of(SRF), UPDATE));
	}

	@Test
	void deletesIncludingPostsThatDeleteOrWithdraw() {
		assertThat(action("DELETE", "/api/accounts/expenses/4")).isEqualTo(DELETE);
		assertThat(action("POST", "/api/srf/4/delete")).isEqualTo(DELETE);
		assertThat(action("POST", "/api/reports/4/withdraw")).isEqualTo(DELETE);
		assertThat(action("POST", "/api/equipment/4/delete")).isEqualTo(DELETE);
	}

	@Test
	void downloadsExport() {
		assertThat(action("GET", "/api/accounts/export.xlsx")).isEqualTo(EXPORT);
		assertThat(action("GET", "/api/clients/export.csv")).isEqualTo(EXPORT);
		assertThat(action("GET", "/api/srf/9/pdf")).isEqualTo(EXPORT);
		assertThat(action("GET", "/api/srf/9/word")).isEqualTo(EXPORT);
		// Reading a client's reply is viewing it.
		assertThat(action("GET", "/api/srf/9/replies/2/pdf")).isEqualTo(VIEW);
	}

	@Test
	void signOffsApprove() {
		assertThat(action("POST", "/api/reports/7/authorise")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/reports/7/return")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/reports/7/amend")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/srf/7/review")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/srf/7/approve")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/srf/7/return")).isEqualTo(APPROVE);
		assertThat(action("POST", "/api/srf/7/signed-copy")).isEqualTo(UPDATE);
		assertThat(req("POST", "/api/staff/tasks/7/reopen")).contains(new Requirement(EnumSet.of(STAFF), APPROVE));
	}

	@Test
	void postsThatOnlyReadNeedView() {
		assertThat(action("POST", "/api/reports/calculate")).isEqualTo(VIEW);
		assertThat(action("POST", "/api/reminders/preview")).isEqualTo(VIEW);
		assertThat(action("POST", "/api/vault/open")).isEqualTo(VIEW);
		assertThat(action("POST", "/api/vault/credentials/3/reveal")).isEqualTo(VIEW);
	}

	@Test
	void sharedLookupsCanBeReadByAnyoneButChangedOnlyWithAModuleThatChangesThem() {
		assertThat(req("GET", "/api/clients")).isEmpty();
		assertThat(req("GET", "/api/requests/12")).isEmpty();
		assertThat(req("GET", "/api/equipment/due")).isEmpty();
		assertThat(req("PUT", "/api/clients/4")).get().satisfies(r -> {
			assertThat(r.action()).isEqualTo(UPDATE);
			assertThat(r.modules()).contains(CLIENT);
		});
		assertThat(action("POST", "/api/equipment")).isEqualTo(CREATE);
		// An export of a shared lookup is not a read.
		assertThat(req("GET", "/api/clients/export.csv")).get().satisfies(r -> assertThat(r.action()).isEqualTo(EXPORT));
	}

	@Test
	void myWorkAndTheDashboardAreAlwaysOpen() {
		for (String path : List.of("/api/staff/me", "/api/staff/my-work", "/api/staff/my-work/count",
				"/api/staff/tasks/5/history", "/api/staff/tasks/5/photo")) {
			assertThat(req("GET", path)).as(path).isEmpty();
		}
		assertThat(req("POST", "/api/staff/tasks/5/start")).isEmpty();
		assertThat(req("POST", "/api/staff/tasks/5/complete")).isEmpty();
		assertThat(req("GET", "/api/dashboard")).isEmpty();
		// The manager parts of Staff Management are not.
		assertThat(req("GET", "/api/staff/people")).contains(new Requirement(EnumSet.of(STAFF), VIEW));
		assertThat(req("POST", "/api/staff/tasks")).contains(new Requirement(EnumSet.of(STAFF), CREATE));
		assertThat(req("DELETE", "/api/staff/tasks/5")).contains(new Requirement(EnumSet.of(STAFF), DELETE));
	}

	@Test
	void everythingElseIsOpenToSignedInUsers() {
		for (String path : List.of("/api/auth/me", "/api/dashboard", "/api/settings/me", "/api/settings/roles",
				"/api/search", "/api/crm/settings")) {
			assertThat(req("GET", path)).as(path).isEmpty();
		}
		assertThat(req("OPTIONS", "/api/accounts")).isEmpty();
	}

	@Test
	void prefixMatchesWholeSegmentsOnly() {
		assertThat(req("GET", "/api/accountsx")).isEmpty();
		assertThat(req("GET", "/api/accounts")).isPresent();
	}
}
