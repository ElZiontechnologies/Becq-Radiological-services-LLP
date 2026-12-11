package com.becq.qamanager.settings;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import java.util.List;

import org.junit.jupiter.api.Test;

class ModuleAccessInterceptorTest {

	@Test
	void moduleOwnedApisAreClosedForEveryMethod() {
		assertThat(ModuleAccessInterceptor.required("GET", "/api/accounts/invoices")).contains(EnumSet.of(AppModule.ACCOUNTS));
		assertThat(ModuleAccessInterceptor.required("POST", "/api/vault/credentials"))
			.contains(EnumSet.of(AppModule.CREDENTIAL_MANAGER));
		assertThat(ModuleAccessInterceptor.required("GET", "/api/reports/7"))
			.contains(EnumSet.of(AppModule.QA_TESTING, AppModule.REPORTS));
		assertThat(ModuleAccessInterceptor.required("GET", "/api/files/3")).contains(EnumSet.of(AppModule.COMPLIANCE));
		assertThat(ModuleAccessInterceptor.required("POST", "/api/srf/5/send")).contains(EnumSet.of(AppModule.SRF));
		assertThat(ModuleAccessInterceptor.required("GET", "/api/feedback")).contains(EnumSet.of(AppModule.CLIENT_FEEDBACK));
	}

	@Test
	void sharedLookupsCanBeReadByAnyoneButChangedOnlyWithAModuleThatChangesThem() {
		assertThat(ModuleAccessInterceptor.required("GET", "/api/clients")).isEmpty();
		assertThat(ModuleAccessInterceptor.required("GET", "/api/requests/12")).isEmpty();
		assertThat(ModuleAccessInterceptor.required("PUT", "/api/clients/4")).get().asInstanceOf(
				org.assertj.core.api.InstanceOfAssertFactories.collection(AppModule.class)).contains(AppModule.CLIENT);
		assertThat(ModuleAccessInterceptor.required("POST", "/api/equipment")).isPresent();
	}

	@Test
	void everythingElseIsOpenToSignedInUsers() {
		for (String path : List.of("/api/auth/me", "/api/dashboard", "/api/settings/me", "/api/search", "/api/crm/settings")) {
			assertThat(ModuleAccessInterceptor.required("GET", path)).as(path).isEmpty();
		}
	}

	@Test
	void prefixMatchesWholeSegmentsOnly() {
		assertThat(ModuleAccessInterceptor.required("GET", "/api/accountsx")).isEmpty();
		assertThat(ModuleAccessInterceptor.required("GET", "/api/accounts")).isPresent();
	}

	@Test
	void unknownModulesAreRejected() {
		org.assertj.core.api.Assertions.assertThatThrownBy(() -> UserAdminService.moduleSet(List.of("qa", "nope")))
			.hasMessageContaining("nope");
		assertThat(UserAdminService.moduleSet(List.of("qa", "reports"))).containsExactly(AppModule.QA_TESTING,
				AppModule.REPORTS);
	}
}
