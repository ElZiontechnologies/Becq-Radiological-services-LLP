package com.becq.qamanager.auth;

import jakarta.servlet.http.HttpServletRequest;

/** Where a request came from, for rate limiting and the audit log. */
public record ClientInfo(String ip, String userAgent) {

	public static ClientInfo from(HttpServletRequest request) {
		return new ClientInfo(truncate(request.getRemoteAddr(), 45), truncate(request.getHeader("User-Agent"), 300));
	}

	private static String truncate(String value, int max) {
		if (value == null) {
			return null;
		}
		String clean = value.replaceAll("\\p{Cntrl}", "");
		return clean.length() <= max ? clean : clean.substring(0, max);
	}
}
