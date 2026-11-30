package com.becq.qamanager.compliance.nabl;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Runs against the separate becq_test database (never the dev one: ULRs can't be deleted).
 * Create it once: docker compose exec db createdb -U becq becq_test
 * Run: ./mvnw test -Dtest=UlrConcurrencyIT
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:postgresql://localhost:5432/becq_test")
class UlrConcurrencyIT {

	@Autowired
	UlrService ulrs;

	@Autowired
	JdbcClient jdbc;

	SessionUser user;

	@BeforeEach
	void user() {
		jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES ('ulr-test', 'ULR Test', 'ADMIN', 'x') ON CONFLICT (username) DO NOTHING""").update();
		long id = jdbc.sql("SELECT id FROM app_user WHERE username = 'ulr-test'").query(Long.class).single();
		user = new SessionUser(id, "ulr-test", "ULR Test", "ADMIN");
	}

	@Test
	void parallelIssuesAreConsecutiveWithoutDuplicates() throws Exception {
		int threads = 20;
		ExecutorService pool = Executors.newFixedThreadPool(threads);
		List<Callable<UlrService.Ulr>> jobs = new ArrayList<>();
		for (int i = 0; i < threads; i++) {
			char loc = i % 2 == 0 ? '0' : '1';
			jobs.add(() -> ulrs.issue(loc, null, user));
		}
		List<Integer> seqs = new ArrayList<>();
		for (Future<UlrService.Ulr> f : pool.invokeAll(jobs)) {
			UlrService.Ulr u = f.get();
			assertThat(u.ulr()).hasSize(26).startsWith("NABLT0926TN19488");
			assertThat(UlrFormat.isValid("NABLT0926TN19488", u.ulr())).isTrue();
			seqs.add(u.seq());
		}
		pool.shutdown();
		seqs.sort(null);
		assertThat(seqs).doesNotHaveDuplicates();
		assertThat(seqs.get(seqs.size() - 1) - seqs.get(0)).isEqualTo(threads - 1);
	}

	@Test
	void cancelledNumberIsNeverReissued() {
		UlrService.Ulr a = ulrs.issue('0', null, user);
		UlrService.Ulr cancelled = ulrs.cancel(a.id(), "Report withdrawn before issue", user);
		assertThat(cancelled.status()).isEqualTo("CANCELLED");
		UlrService.Ulr b = ulrs.issue('0', null, user);
		assertThat(b.seq()).isEqualTo(a.seq() + 1);
		assertThatThrownBy(() -> ulrs.cancel(a.id(), "again again", user)).hasMessageContaining("already cancelled");
		assertThatThrownBy(() -> jdbc.sql("DELETE FROM ulr_register WHERE id = :id").param("id", b.id()).update())
			.hasMessageContaining("never be deleted");
	}
}
