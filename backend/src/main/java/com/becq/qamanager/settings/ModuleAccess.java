package com.becq.qamanager.settings;

import java.util.Collection;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Which modules a user may use. Administrators always have all of them. */
@Service
public class ModuleAccess {

	static final String ADMIN = "ADMIN";

	private final JdbcClient jdbc;

	public ModuleAccess(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public Set<AppModule> modulesOf(SessionUser user) {
		if (user == null) {
			return EnumSet.noneOf(AppModule.class);
		}
		return ADMIN.equals(user.role()) ? EnumSet.allOf(AppModule.class) : granted(user.id());
	}

	/** True when the user has at least one of the modules. */
	public boolean hasAny(SessionUser user, Collection<AppModule> modules) {
		Set<AppModule> mine = modulesOf(user);
		return modules.stream().anyMatch(mine::contains);
	}

	Set<AppModule> granted(long userId) {
		Set<AppModule> modules = EnumSet.noneOf(AppModule.class);
		jdbc.sql("SELECT module FROM user_module WHERE user_id = :id")
			.param("id", userId)
			.query(String.class)
			.list()
			.forEach(key -> AppModule.ofKey(key).ifPresent(modules::add));
		return modules;
	}

	/** Replaces the user's modules. Called inside the transaction that saves the user. */
	@Transactional
	void replace(long userId, Collection<AppModule> modules) {
		jdbc.sql("DELETE FROM user_module WHERE user_id = :id").param("id", userId).update();
		for (String key : modules.stream().map(AppModule::key).collect(Collectors.toCollection(java.util.TreeSet::new))) {
			jdbc.sql("INSERT INTO user_module (user_id, module) VALUES (:id, :module)")
				.param("id", userId)
				.param("module", key)
				.update();
		}
	}
}
