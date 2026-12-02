package com.becq.qamanager.crm.common;

import java.time.LocalDate;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** The dates every due and ageing query compares with. */
@Component
public class QaDates {

	/** Days a request may wait in NEW before it counts as stuck. */
	private static final int STUCK_DAYS = 7;

	/** Days a request may stay IN_PROGRESS without any change before it counts as stuck. */
	private static final int IN_PROGRESS_DAYS = 14;

	private final Today today;
	private final Settings settings;

	public QaDates(Today today, Settings settings) {
		this.today = today;
		this.settings = settings;
	}

	public LocalDate today() {
		return today.date();
	}

	/** Adds :today, :soon, :stuckBefore and :inProgressBefore to a query. */
	public JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql) {
		return sql.param("today", today())
			.param("soon", today().plusDays(settings.dueSoonDays()))
			.param("stuckBefore", today().minusDays(STUCK_DAYS))
			.param("inProgressBefore", today().minusDays(IN_PROGRESS_DAYS));
	}
}
