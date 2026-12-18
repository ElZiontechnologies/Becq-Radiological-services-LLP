package com.becq.qamanager.reports.calculation;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.List;
import java.util.Objects;

/** Number helpers for readings typed as text. An empty or unreadable cell counts as "not entered" ({@code null}). */
final class Num {

	static final MathContext MC = new MathContext(20, RoundingMode.HALF_EVEN);
	static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
	static final BigDecimal SIXTY = BigDecimal.valueOf(60);
	static final String DASH = "—";

	/** More digits or decimals than this is not a reading; a number like 1e-99999999 would keep the server busy for hours. */
	private static final int MAX_DIGITS = 40;

	private Num() {
	}

	static BigDecimal parse(String text) {
		if (text == null || text.isBlank()) {
			return null;
		}
		try {
			BigDecimal value = new BigDecimal(text.replace(",", "").trim());
			return value.precision() > MAX_DIGITS || value.scale() > MAX_DIGITS || value.scale() < -MAX_DIGITS ? null : value;
		}
		catch (NumberFormatException e) {
			return null;
		}
	}

	static BigDecimal of(String number) {
		return new BigDecimal(number);
	}

	/** The cells that hold a number. */
	static List<BigDecimal> values(List<String> cells) {
		return cells.stream().map(Num::parse).filter(Objects::nonNull).toList();
	}

	/** Non-null and not zero: a value that can be divided by. */
	static boolean usable(BigDecimal value) {
		return value != null && value.signum() != 0;
	}

	/** {@code null} when the divisor is missing or zero. */
	static BigDecimal div(BigDecimal a, BigDecimal b) {
		return a == null || !usable(b) ? null : a.divide(b, MC);
	}

	static BigDecimal mean(List<BigDecimal> values) {
		return values.isEmpty() ? null : sum(values).divide(BigDecimal.valueOf(values.size()), MC);
	}

	/** Sample standard deviation (n − 1), as Excel's STDEV. */
	static BigDecimal sampleSd(List<BigDecimal> values) {
		if (values.size() < 2) {
			return BigDecimal.ZERO;
		}
		BigDecimal m = mean(values);
		BigDecimal squares = sum(values.stream().map(v -> v.subtract(m).pow(2)).toList());
		return squares.divide(BigDecimal.valueOf(values.size() - 1L), MC).sqrt(MC);
	}

	static BigDecimal max(List<BigDecimal> values) {
		return values.stream().max(BigDecimal::compareTo).orElse(null);
	}

	static BigDecimal min(List<BigDecimal> values) {
		return values.stream().min(BigDecimal::compareTo).orElse(null);
	}

	static boolean le(BigDecimal a, BigDecimal b) {
		return a.compareTo(b) <= 0;
	}

	static boolean lt(BigDecimal a, BigDecimal b) {
		return a.compareTo(b) < 0;
	}

	static boolean ge(BigDecimal a, BigDecimal b) {
		return a.compareTo(b) >= 0;
	}

	/** Rounded for display, or a dash when there is no value. */
	static String fmt(BigDecimal value, int decimals) {
		return value == null ? DASH : value.setScale(decimals, RoundingMode.HALF_UP).toPlainString();
	}

	/** As typed, without trailing zeros, e.g. 2.0 → 2. */
	static String plain(BigDecimal value) {
		return value.stripTrailingZeros().toPlainString();
	}

	/** Typed text, or a dash when the cell is empty. */
	static String orDash(String text) {
		return text == null || text.isBlank() ? DASH : text.trim();
	}

	static String cell(List<String> cells, int index) {
		return index < cells.size() ? cells.get(index) : null;
	}

	private static BigDecimal sum(List<BigDecimal> values) {
		return values.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
	}
}
