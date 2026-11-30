package com.becq.qamanager.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Sign-in protection limits.
 *
 * @param maxFailedAttempts wrong passwords in a row before an account is locked
 * @param lockMinutes       how long a locked account stays locked
 * @param ipMaxFailures     failed sign-ins allowed from one IP address per window
 * @param ipWindowMinutes   length of the per-IP window
 */
@ConfigurationProperties("app.security")
public record SecurityProperties(
		@DefaultValue("5") int maxFailedAttempts,
		@DefaultValue("15") int lockMinutes,
		@DefaultValue("20") int ipMaxFailures,
		@DefaultValue("15") int ipWindowMinutes) {
}
