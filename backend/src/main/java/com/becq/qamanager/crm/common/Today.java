package com.becq.qamanager.crm.common;

import java.time.LocalDate;
import java.time.ZoneId;

import org.springframework.stereotype.Component;

/**
 * Today's date in India. The server may run in UTC, where the date is still yesterday until 05:30 IST,
 * which would show the wrong due status every morning.
 */
@Component
public class Today {

	public static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

	public LocalDate date() {
		return LocalDate.now(ZONE);
	}
}
