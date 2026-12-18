package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import com.becq.qamanager.staff.StaffService;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** The sign-ins offered in the staff dialog. */
class StaffLoginsTest extends CrmIntegrationTest {

	@Autowired
	StaffService staff;

	@Test
	void aLinkedSignInStaysOfferedToItsOwnStaffMemberWhenItIsDisabled() {
		long id = ((Number) staff.create(new StaffService.StaffForm("Ravi", "", "QA_ENGINEER", "", "", "", null, true, "",
				null, "", null, engineer.id()), null, admin).get("id")).longValue();
		jdbc.sql("UPDATE app_user SET active = false WHERE id = :id").param("id", engineer.id()).update();

		assertThat(staff.logins(admin, id)).extracting((row) -> row.get("username")).contains("engineer");
		assertThat(staff.logins(admin, null)).extracting((row) -> row.get("username")).doesNotContain("engineer");
	}
}
