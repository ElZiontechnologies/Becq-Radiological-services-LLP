package com.becq.qamanager.compliance.nabl;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * CO-08: issues ULR numbers. The year's counter row is locked (SELECT ... FOR UPDATE), so two reports authorised at
 * the same moment get consecutive numbers. Numbers are never reused: a cancelled ULR stays in the register.
 * QA &amp; Reports calls {@link #issue} when a report is authorised.
 */
@Service
public class UlrService {

	public record Ulr(long id, String ulr, int year, int seq, String location, Long serviceRequestItemId,
			LocalDate issuedOn, String issuedBy, String status, String cancelReason, OffsetDateTime cancelledAt) {
	}

	private final JdbcClient jdbc;
	private final ComplianceAudit audit;
	private final IndiaToday today;
	private final String prefix;

	public UlrService(JdbcClient jdbc, ComplianceAudit audit, IndiaToday today,
			@Value("${app.compliance.ulr-prefix}") String prefix) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.today = today;
		this.prefix = prefix;
		UlrFormat.format(prefix, 2026, '0', 1); // fail at startup if the prefix is wrong
	}

	public String prefix() {
		return prefix;
	}

	@Transactional
	public Ulr issue(char location, Long serviceRequestItemId, SessionUser user) {
		if (location != '0' && location != '1') {
			throw ComplianceException.invalid("location", "Choose lab (0) or site (1)");
		}
		LocalDate date = today.date();
		int year = date.getYear();
		jdbc.sql("INSERT INTO ulr_sequence (year, last_no) VALUES (:y, 0) ON CONFLICT (year) DO NOTHING")
			.param("y", year).update();
		int last = jdbc.sql("SELECT last_no FROM ulr_sequence WHERE year = :y FOR UPDATE")
			.param("y", year).query(Integer.class).single();
		int seq = last + 1;
		if (seq > UlrFormat.MAX_SEQ) {
			throw new ComplianceException(org.springframework.http.HttpStatus.CONFLICT,
					"All ULR numbers for " + year + " are used", null);
		}
		String ulr = UlrFormat.format(prefix, year, location, seq);
		jdbc.sql("UPDATE ulr_sequence SET last_no = :s WHERE year = :y").param("s", seq).param("y", year).update();
		long id = jdbc.sql("""
				INSERT INTO ulr_register (ulr, year, seq, location, service_request_item_id, issued_on, issued_by)
				VALUES (:ulr, :y, :s, :loc, :item, :on, :by) RETURNING id""")
			.param("ulr", ulr).param("y", year).param("s", seq).param("loc", String.valueOf(location))
			.param("item", serviceRequestItemId).param("on", date).param("by", user.id())
			.query(Long.class).single();
		audit.record(user.id(), "ULR_ISSUED", "ulr_register", id, Map.of("ulr", ulr));
		return get(id);
	}

	@Transactional
	public Ulr cancel(long id, String reason, SessionUser user) {
		Ulr u = get(id);
		if ("CANCELLED".equals(u.status())) {
			throw ComplianceException.invalid(null, "This ULR is already cancelled");
		}
		String r = reason == null ? "" : reason.strip();
		if (r.length() < 5) {
			throw ComplianceException.invalid("reason", "Enter why the ULR is cancelled (at least 5 characters)");
		}
		if (r.length() > 300) {
			throw ComplianceException.invalid("reason", "Use at most 300 characters");
		}
		jdbc.sql("""
				UPDATE ulr_register SET status = 'CANCELLED', cancel_reason = :r, cancelled_by = :u, cancelled_at = now()
				WHERE id = :id""")
			.param("r", r).param("u", user.id()).param("id", id).update();
		audit.record(user.id(), "ULR_CANCELLED", "ulr_register", id, Map.of("ulr", u.ulr(), "reason", r));
		return get(id);
	}

	public List<Ulr> list(Integer year) {
		int y = year == null ? today.date().getYear() : year;
		return jdbc.sql(SELECT + " WHERE r.year = :y ORDER BY r.seq DESC").param("y", y).query(Ulr.class).list();
	}

	public Ulr get(long id) {
		return jdbc.sql(SELECT + " WHERE r.id = :id").param("id", id).query(Ulr.class).optional()
			.orElseThrow(() -> ComplianceException.notFound("ULR"));
	}

	private static final String SELECT = """
			SELECT r.id, r.ulr, r.year, r.seq, r.location, r.service_request_item_id, r.issued_on,
			       u.full_name AS issued_by, r.status, r.cancel_reason, r.cancelled_at
			FROM ulr_register r LEFT JOIN app_user u ON u.id = r.issued_by""";
}
