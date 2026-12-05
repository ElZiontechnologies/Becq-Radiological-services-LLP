package com.becq.qamanager.auth;

/** Role names stored in {@code app_user.role} and carried in {@link SessionUser#role()}. */
public final class Roles {

	public static final String ADMIN = "ADMIN";
	public static final String TECHNICAL_MANAGER = "TECHNICAL_MANAGER";
	public static final String ENGINEER = "ENGINEER";
	public static final String ACCOUNTS = "ACCOUNTS";
	public static final String VIEWER = "VIEWER";

	private Roles() {
	}
}
