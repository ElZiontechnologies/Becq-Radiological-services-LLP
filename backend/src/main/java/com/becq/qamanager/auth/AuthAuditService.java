package com.becq.qamanager.auth;

import java.sql.Types;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Writes sign-in activity to the auth_audit table and the application log. */
@Service
public class AuthAuditService {

	private static final Logger log = LoggerFactory.getLogger(AuthAuditService.class);

	private final JdbcClient jdbc;

	public AuthAuditService(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void record(AuthEvent event, Long userId, String username, ClientInfo client) {
		log.info("auth event={} username={} ip={}", event, username, client.ip());
		try {
			jdbc.sql("""
					INSERT INTO auth_audit (user_id, username, event, ip_address, user_agent)
					VALUES (:userId, :username, :event, :ip, :userAgent)""")
				.param("userId", userId, Types.BIGINT)
				.param("username", username, Types.VARCHAR)
				.param("event", event.name())
				.param("ip", client.ip(), Types.VARCHAR)
				.param("userAgent", client.userAgent(), Types.VARCHAR)
				.update();
		}
		catch (DataAccessException ex) {
			log.error("Could not write auth audit record for event {}", event, ex);
		}
	}

	public void logout(SessionUser user, HttpServletRequest request) {
		record(AuthEvent.LOGOUT, user.id(), user.username(), ClientInfo.from(request));
	}
}
