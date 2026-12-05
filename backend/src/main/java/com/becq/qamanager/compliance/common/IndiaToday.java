package com.becq.qamanager.compliance.common;

import java.time.LocalDate;
import java.time.ZoneId;

import org.springframework.stereotype.Component;

/** Today's date in India, whatever the server's time zone. */
@Component
public class IndiaToday {

	public static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

	public LocalDate date() {
		return LocalDate.now(ZONE);
	}
}
