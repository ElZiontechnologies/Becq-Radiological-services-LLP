package com.becq.qamanager.compliance.common;

import java.util.List;

/** One page of a list. page starts at 1. */
public record Paged<T>(List<T> items, long total, int page, int pageSize) {

	public static final int SIZE = 10;

	/** The nearest page that exists, so deleting the last row of the last page doesn't leave an empty screen. */
	public static int clamp(int wanted, long total) {
		long pages = Math.max(1, (total + SIZE - 1) / SIZE);
		return (int) Math.max(1, Math.min(wanted, pages));
	}
}
