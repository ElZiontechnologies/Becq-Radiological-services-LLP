package com.becq.qamanager.rls;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;

import javax.sql.DataSource;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.datasource.DelegatingDataSource;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * Tells PostgreSQL who is signed in, on every connection the app takes from the pool, for the row-level security
 * policies (migration V57): {@code app.user_id} and {@code app.role}. Both are emptied when nobody is signed in
 * (start-up, migrations, scheduled jobs, public links), and the policies then let every row through, so only signed-in
 * users are narrowed. The values are set on each checkout, so a pooled connection never keeps the previous user's.
 */
public class RowSecurityDataSource extends DelegatingDataSource implements AutoCloseable {

	private static final String SET = "SELECT set_config('app.user_id', ?, false), set_config('app.role', ?, false)";

	public RowSecurityDataSource(DataSource target) {
		super(target);
	}

	/** Set while the signed-in user is being looked up on this thread. */
	private static final ThreadLocal<Boolean> LOOKING_UP = new ThreadLocal<>();

	@Override
	public Connection getConnection() throws SQLException {
		SessionUser user = signedIn();
		return identify(super.getConnection(), user);
	}

	@Override
	public Connection getConnection(String username, String password) throws SQLException {
		SessionUser user = signedIn();
		return identify(super.getConnection(username, password), user);
	}

	private static Connection identify(Connection connection, SessionUser user) throws SQLException {
		try (PreparedStatement statement = connection.prepareStatement(SET)) {
			statement.setString(1, user == null ? "" : Long.toString(user.id()));
			statement.setString(2, user == null ? "" : user.role());
			statement.execute();
		}
		catch (SQLException ex) {
			connection.close();
			throw ex;
		}
		return connection;
	}

	/**
	 * The signed-in user, looked up before a connection is borrowed. Reading the security context can load the HTTP
	 * session from the database, which takes a connection itself: that inner lookup runs without a user (the session
	 * tables have no row rules), so each thread holds one connection at a time and the lookup never recurses.
	 */
	static SessionUser signedIn() {
		if (LOOKING_UP.get() != null) {
			return null;
		}
		LOOKING_UP.set(Boolean.TRUE);
		try {
			Authentication auth = SecurityContextHolder.getContext().getAuthentication();
			return auth != null && auth.getPrincipal() instanceof SessionUser user ? user : null;
		}
		finally {
			LOOKING_UP.remove();
		}
	}

	/** Closes the pool underneath when the application stops. */
	@Override
	public void close() throws Exception {
		if (getTargetDataSource() instanceof AutoCloseable pool) {
			pool.close();
		}
	}
}
