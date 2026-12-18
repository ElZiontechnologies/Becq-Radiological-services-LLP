package com.becq.qamanager.crm.common;

import java.time.LocalDate;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Hands out client codes and request numbers. The series row stays locked until the caller's transaction ends,
 * so two saves in the same second never get the same number and a failed save leaves no gap.
 */
@Service
public class NumberSeriesService {

	private record Series(String prefix, long nextNumber, int digits) {
	}

	private final JdbcClient jdbc;

	public NumberSeriesService(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	@Transactional(propagation = Propagation.MANDATORY)
	public String next(String series, LocalDate date) {
		Series row = jdbc.sql("SELECT prefix, next_number, digits FROM number_series WHERE series = :series FOR UPDATE")
			.param("series", series)
			.query((rs, n) -> new Series(rs.getString("prefix"), rs.getLong("next_number"), rs.getInt("digits")))
			.single();
		jdbc.sql("UPDATE number_series SET next_number = next_number + 1 WHERE series = :series")
			.param("series", series)
			.update();
		return format(row.prefix(), row.nextNumber(), row.digits(), date);
	}

	/** The number {@link #next} would give, {@code skip} places further on, without using it up. */
	public String peek(String series, LocalDate date, int skip) {
		Series row = jdbc.sql("SELECT prefix, next_number, digits FROM number_series WHERE series = :series")
			.param("series", series)
			.query((rs, n) -> new Series(rs.getString("prefix"), rs.getLong("next_number"), rs.getInt("digits")))
			.single();
		return format(row.prefix(), row.nextNumber() + skip, row.digits(), date);
	}

	/** This number as the series writes it on that date, whether or not it was given out. */
	public String written(String series, long number, LocalDate date) {
		return jdbc.sql("SELECT prefix, digits FROM number_series WHERE series = :series")
			.param("series", series)
			.query((rs, n) -> format(rs.getString("prefix"), number, rs.getInt("digits"), date))
			.single();
	}

	static String format(String prefix, long number, int digits, LocalDate date) {
		String year = String.format("%02d", date.getYear() % 100);
		return prefix.replace("{YY}", year) + String.format("%0" + digits + "d", number);
	}
}
