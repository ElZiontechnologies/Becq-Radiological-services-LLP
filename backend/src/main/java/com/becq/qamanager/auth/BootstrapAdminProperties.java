package com.becq.qamanager.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** First administrator account, read from BOOTSTRAP_ADMIN_* environment variables. */
@ConfigurationProperties("app.bootstrap-admin")
public record BootstrapAdminProperties(
		String username,
		String password,
		@DefaultValue("Administrator") String name) {

	/** Keeps the password out of logs. */
	@Override
	public String toString() {
		return "BootstrapAdminProperties[username=" + username + ", name=" + name + "]";
	}
}
