package com.becq.qamanager.settings;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.settings.RoleAdminService.RoleRow;

import org.junit.jupiter.api.Test;

class RoleRulesTest {

	private static final RoleRow ADMINISTRATOR = new RoleRow(1, "ADMIN", "Administrator", "ADMIN", true, "");
	private static final RoleRow ENGINEER = new RoleRow(4, "ENGINEER", "QA Engineer", "ENGINEER", true, "");
	private static final RoleRow FIELD = new RoleRow(9, "custom-field-engineer", "Field Engineer", "ENGINEER", false, "");

	@Test
	void administratorCantBeEdited() {
		assertThatThrownBy(() -> RoleAdminService.requireEditable(ADMINISTRATOR)).hasMessageContaining("Administrator");
		assertThatCode(() -> RoleAdminService.requireEditable(ENGINEER)).doesNotThrowAnyException();
		assertThatCode(() -> RoleAdminService.requireEditable(FIELD)).doesNotThrowAnyException();
	}

	@Test
	void builtInRolesCantBeDeleted() {
		assertThatThrownBy(() -> RoleAdminService.requireDeletable(ENGINEER, 0)).hasMessageContaining("built-in");
		assertThatThrownBy(() -> RoleAdminService.requireDeletable(ADMINISTRATOR, 0)).hasMessageContaining("built-in");
	}

	@Test
	void aRoleWithUsersCantBeDeleted() {
		assertThatThrownBy(() -> RoleAdminService.requireDeletable(FIELD, 2)).hasMessageContaining("2 users");
		assertThatCode(() -> RoleAdminService.requireDeletable(FIELD, 0)).doesNotThrowAnyException();
	}

	@Test
	void customRolesAreBasedOnABuiltInRoleOtherThanAdministrator() {
		assertThat(RoleAdminService.customBase("ENGINEER")).isEqualTo("ENGINEER");
		assertThatThrownBy(() -> RoleAdminService.customBase("ADMIN")).hasMessageContaining("Administrator");
		assertThatThrownBy(() -> RoleAdminService.customBase("NOPE")).hasMessageContaining("based on");
		assertThatThrownBy(() -> RoleAdminService.customBase(null)).hasMessageContaining("based on");
	}

	@Test
	void atLeastOneActiveAdministratorStays() {
		assertThatThrownBy(() -> UserAdminService.requireAdminsRemain("ADMIN", true, "ADMIN", false, 1))
			.hasMessage("At least one active administrator is needed");
		assertThatThrownBy(() -> UserAdminService.requireAdminsRemain("ADMIN", true, "ENGINEER", true, 1))
			.hasMessage("At least one active administrator is needed");
		assertThatCode(() -> UserAdminService.requireAdminsRemain("ADMIN", true, "ADMIN", false, 2))
			.doesNotThrowAnyException();
		assertThatCode(() -> UserAdminService.requireAdminsRemain("ENGINEER", true, "ENGINEER", false, 1))
			.doesNotThrowAnyException();
	}

	@Test
	void administratorsCantDemoteOrDisableThemselves() {
		assertThatThrownBy(() -> UserAdminService.requireNotSelf(true, "ADMIN", false)).isNotNull();
		assertThatThrownBy(() -> UserAdminService.requireNotSelf(true, "VIEWER", true)).isNotNull();
		assertThatCode(() -> UserAdminService.requireNotSelf(false, "VIEWER", false)).doesNotThrowAnyException();
	}

	@Test
	void anyActionBringsViewAndUnknownKeysAreRefused() {
		Map<AppModule, Set<PermissionAction>> parsed = RoleAdminService
			.parse(Map.of("qa", List.of("UPDATE"), "accounts", List.of()));
		assertThat(parsed).containsOnlyKeys(AppModule.QA_TESTING);
		assertThat(parsed.get(AppModule.QA_TESTING)).isEqualTo(EnumSet.of(PermissionAction.VIEW, PermissionAction.UPDATE));
		assertThatThrownBy(() -> RoleAdminService.parse(Map.of("nope", List.of("VIEW")))).hasMessageContaining("nope");
		assertThatThrownBy(() -> RoleAdminService.parse(Map.of("qa", List.of("FLY")))).hasMessageContaining("FLY");
	}

	@Test
	void permissionsAllowAnActionOnAnyOfTheModules() {
		Map<AppModule, Set<PermissionAction>> qaOnly = Map.of(AppModule.QA_TESTING,
				EnumSet.of(PermissionAction.VIEW, PermissionAction.UPDATE));
		assertThat(PermissionService.hasAny(qaOnly, EnumSet.of(AppModule.QA_TESTING, AppModule.REPORTS),
				PermissionAction.UPDATE)).isTrue();
		assertThat(PermissionService.hasAny(qaOnly, EnumSet.of(AppModule.QA_TESTING, AppModule.REPORTS),
				PermissionAction.CREATE)).isFalse();
		assertThat(PermissionService.hasAny(qaOnly, EnumSet.of(AppModule.ACCOUNTS), PermissionAction.VIEW)).isFalse();
	}
}
