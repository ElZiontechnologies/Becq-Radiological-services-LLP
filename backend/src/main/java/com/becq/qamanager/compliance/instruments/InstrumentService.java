package com.becq.qamanager.compliance.instruments;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.IndiaToday;
import com.becq.qamanager.compliance.files.FileStorageService;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Calibration;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CalibrationForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Check;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CheckForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Detail;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Instrument;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Usage;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Instruments and calibration (CO-14 to CO-17).
 * QA &amp; Reports uses {@link #isUsable}, {@link #requireUsable} and {@link #recordUsage}.
 */
@Service
public class InstrumentService {

	private static final String SELECT = """
			SELECT i.id, i.name, i.instrument_type, i.make, i.model, i.serial_no, i.range_text, i.remarks, i.active,
			       c.calibrated_on, c.valid_until
			FROM instrument i
			LEFT JOIN LATERAL (SELECT calibrated_on, valid_until FROM instrument_calibration
			                   WHERE instrument_id = i.id AND active ORDER BY valid_until DESC LIMIT 1) c ON TRUE
			""";

	private final JdbcClient jdbc;
	private final FileStorageService files;
	private final ComplianceAudit audit;
	private final IndiaToday today;

	public InstrumentService(JdbcClient jdbc, FileStorageService files, ComplianceAudit audit, IndiaToday today) {
		this.jdbc = jdbc;
		this.files = files;
		this.audit = audit;
		this.today = today;
	}

	public List<Instrument> list(boolean includeInactive) {
		return jdbc.sql(SELECT + " WHERE i.active OR :all ORDER BY i.active DESC, c.valid_until NULLS FIRST, i.name")
			.param("all", includeInactive)
			.query((rs, n) -> map(rs))
			.list();
	}

	public Instrument get(long id) {
		return jdbc.sql(SELECT + " WHERE i.id = :id").param("id", id).query((rs, n) -> map(rs)).optional()
			.orElseThrow(() -> ComplianceException.notFound("Instrument"));
	}

	public Detail detail(long id) {
		Instrument instrument = get(id);
		List<Calibration> calibrations = jdbc.sql("""
				SELECT c.id, c.lab, c.certificate_no, c.calibrated_on, c.valid_until, c.file_id,
				       f.original_name AS file_name, c.active
				FROM instrument_calibration c LEFT JOIN stored_file f ON f.id = c.file_id
				WHERE c.instrument_id = :id ORDER BY c.active DESC, c.valid_until DESC""")
			.param("id", id).query(Calibration.class).list();
		List<Check> checks = jdbc.sql("""
				SELECT c.id, c.checked_on, c.checked_by, c.result, c.remarks, c.file_id, f.original_name AS file_name
				FROM intermediate_check c LEFT JOIN stored_file f ON f.id = c.file_id
				WHERE c.instrument_id = :id ORDER BY c.checked_on DESC, c.id DESC""")
			.param("id", id).query(Check.class).list();
		List<Usage> usage = jdbc.sql("""
				SELECT u.id, u.test_date, r.request_no, cl.name AS client_name, it.ulr_no
				FROM instrument_usage u
				JOIN service_request_item it ON it.id = u.service_request_item_id
				JOIN service_request r ON r.id = it.request_id
				JOIN client cl ON cl.id = r.client_id
				WHERE u.instrument_id = :id ORDER BY u.test_date DESC, u.id DESC""")
			.param("id", id).query(Usage.class).list();
		return new Detail(instrument, calibrations, checks, usage);
	}

	@Transactional
	public Instrument create(InstrumentForm form, SessionUser user) {
		InstrumentForm c = validate(form);
		long id = bind(jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, model, serial_no, range_text, remarks, created_by, updated_by)
				VALUES (:name, :type, :make, :model, :serial, :range, :remarks, :user, :user) RETURNING id"""), c, user)
			.query(Long.class).single();
		audit.record(user.id(), "CREATED", "instrument", id, Map.of("name", c.name(), "serialNo", c.serialNo()));
		return get(id);
	}

	@Transactional
	public Instrument update(long id, InstrumentForm form, SessionUser user) {
		requireActive(id);
		InstrumentForm c = validate(form);
		bind(jdbc.sql("""
				UPDATE instrument SET name = :name, instrument_type = :type, make = :make, model = :model,
				       serial_no = :serial, range_text = :range, remarks = :remarks, updated_by = :user, updated_at = now()
				WHERE id = :id"""), c, user)
			.param("id", id).update();
		audit.record(user.id(), "UPDATED", "instrument", id, Map.of("name", c.name(), "serialNo", c.serialNo()));
		return get(id);
	}

	@Transactional
	public Instrument setActive(long id, boolean active, SessionUser user) {
		get(id);
		jdbc.sql("UPDATE instrument SET active = :a, updated_by = :user, updated_at = now() WHERE id = :id")
			.param("a", active).param("user", user.id()).param("id", id).update();
		audit.record(user.id(), active ? "REACTIVATED" : "DEACTIVATED", "instrument", id, null);
		return get(id);
	}

	@Transactional
	public Detail addCalibration(long id, CalibrationForm f, MultipartFile file, SessionUser user) {
		requireActive(id);
		String lab = required(f.lab(), "lab", "Enter the calibration lab", 150);
		String no = required(f.certificateNo(), "certificateNo", "Enter the certificate number", 60);
		LocalDate on = pastDate(f.calibratedOn(), "calibratedOn", "Enter the calibration date");
		LocalDate until = f.validUntil() == null ? Calibrations.defaultValidUntil(on) : f.validUntil();
		if (until.isBefore(on)) {
			throw ComplianceException.invalid("validUntil", "Valid until must be on or after the calibration date");
		}
		Long fileId = upload(file, "instrument_calibration", user);
		long calibrationId = jdbc.sql("""
				INSERT INTO instrument_calibration (instrument_id, lab, certificate_no, calibrated_on, valid_until, file_id, created_by)
				VALUES (:id, :lab, :no, :on, :until, :file, :user) RETURNING id""")
			.param("id", id).param("lab", lab).param("no", no).param("on", on).param("until", until)
			.param("file", fileId).param("user", user.id()).query(Long.class).single();
		audit.record(user.id(), "CREATED", "instrument_calibration", calibrationId,
				Map.of("instrumentId", id, "certificateNo", no, "validUntil", until.toString()));
		return detail(id);
	}

	/** Takes back a calibration entered by mistake. It stays in the history. */
	@Transactional
	public Detail removeCalibration(long id, long calibrationId, SessionUser user) {
		int changed = jdbc.sql("""
				UPDATE instrument_calibration SET active = FALSE
				WHERE id = :c AND instrument_id = :id AND active""")
			.param("c", calibrationId).param("id", id).update();
		if (changed == 0) {
			throw ComplianceException.notFound("Calibration");
		}
		audit.record(user.id(), "DEACTIVATED", "instrument_calibration", calibrationId, Map.of("instrumentId", id));
		return detail(id);
	}

	@Transactional
	public Detail addCheck(long id, CheckForm f, MultipartFile file, SessionUser user) {
		requireActive(id);
		LocalDate on = pastDate(f.checkedOn(), "checkedOn", "Enter the check date");
		String by = required(f.checkedBy(), "checkedBy", "Enter who did the check", 120);
		if (!"PASS".equals(f.result()) && !"FAIL".equals(f.result())) {
			throw ComplianceException.invalid("result", "Choose Pass or Fail");
		}
		String remarks = optional(f.remarks(), "remarks", 500);
		Long fileId = upload(file, "intermediate_check", user);
		long checkId = jdbc.sql("""
				INSERT INTO intermediate_check (instrument_id, checked_on, checked_by, result, remarks, file_id, created_by)
				VALUES (:id, :on, :by, :result, :remarks, :file, :user) RETURNING id""")
			.param("id", id).param("on", on).param("by", by).param("result", f.result()).param("remarks", remarks)
			.param("file", fileId).param("user", user.id()).query(Long.class).single();
		audit.record(user.id(), "CREATED", "intermediate_check", checkId, Map.of("instrumentId", id, "result", f.result()));
		return detail(id);
	}

	/** True when the instrument is active and a calibration covers the test date. */
	public boolean isUsable(long instrumentId, LocalDate testDate) {
		return jdbc.sql("""
				SELECT EXISTS (SELECT 1 FROM instrument i JOIN instrument_calibration c ON c.instrument_id = i.id
				               WHERE i.id = :id AND i.active AND c.active AND :on BETWEEN c.calibrated_on AND c.valid_until)""")
			.param("id", instrumentId).param("on", testDate).query(Boolean.class).single();
	}

	/** CO-15: refuses an instrument whose calibration doesn't cover the test date. */
	public void requireUsable(long instrumentId, LocalDate testDate) {
		Instrument i = get(instrumentId);
		if (!isUsable(instrumentId, testDate)) {
			throw new ComplianceException(HttpStatus.CONFLICT,
					i.name() + " (" + i.serialNo() + ") has no valid calibration on " + testDate, "instruments");
		}
	}

	/** CO-17: called by QA &amp; Reports. Saves nothing if any instrument is refused. */
	@Transactional
	public void recordUsage(long serviceRequestItemId, List<Long> instrumentIds, LocalDate testDate, SessionUser user) {
		for (long instrumentId : instrumentIds) {
			requireUsable(instrumentId, testDate);
			jdbc.sql("""
					INSERT INTO instrument_usage (instrument_id, service_request_item_id, test_date, created_by)
					VALUES (:i, :item, :on, :user)
					ON CONFLICT (instrument_id, service_request_item_id) DO UPDATE SET test_date = EXCLUDED.test_date""")
				.param("i", instrumentId).param("item", serviceRequestItemId).param("on", testDate)
				.param("user", user.id()).update();
		}
		audit.record(user.id(), "USED", "service_request_item", serviceRequestItemId,
				Map.of("instrumentIds", instrumentIds, "testDate", testDate.toString()));
	}

	private Instrument map(ResultSet rs) throws SQLException {
		LocalDate now = today.date();
		LocalDate until = rs.getObject("valid_until", LocalDate.class);
		return new Instrument(rs.getLong("id"), rs.getString("name"), rs.getString("instrument_type"),
				rs.getString("make"), rs.getString("model"), rs.getString("serial_no"), rs.getString("range_text"),
				rs.getString("remarks"), rs.getBoolean("active"), rs.getObject("calibrated_on", LocalDate.class), until,
				Calibrations.status(until, now), until == null ? null : ChronoUnit.DAYS.between(now, until));
	}

	private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec spec, InstrumentForm c, SessionUser user) {
		return spec.param("name", c.name()).param("type", c.instrumentType()).param("make", c.make())
			.param("model", c.model()).param("serial", c.serialNo()).param("range", c.rangeText())
			.param("remarks", c.remarks()).param("user", user.id());
	}

	/** Trims and checks every field. Package-private for tests. */
	static InstrumentForm validate(InstrumentForm f) {
		return new InstrumentForm(required(f.name(), "name", "Enter the instrument name", 120),
				required(f.instrumentType(), "instrumentType", "Enter the type", 80),
				required(f.make(), "make", "Enter the make", 80), optional(f.model(), "model", 80),
				required(f.serialNo(), "serialNo", "Enter the serial number", 60),
				optional(f.rangeText(), "rangeText", 150), optional(f.remarks(), "remarks", 500));
	}

	private void requireActive(long id) {
		if (!get(id).active()) {
			throw ComplianceException.invalid(null, "Reactivate this instrument before changing it");
		}
	}

	private LocalDate pastDate(LocalDate date, String field, String missing) {
		if (date == null) {
			throw ComplianceException.invalid(field, missing);
		}
		if (date.isAfter(today.date())) {
			throw ComplianceException.invalid(field, "The date can't be in the future");
		}
		return date;
	}

	private Long upload(MultipartFile file, String owner, SessionUser user) {
		return file == null || file.isEmpty() ? null : files.store(file, owner, user).id();
	}

	private static String required(String value, String field, String missing, int max) {
		String v = optional(value, field, max);
		if (v == null) {
			throw ComplianceException.invalid(field, missing);
		}
		return v;
	}

	private static String optional(String value, String field, int max) {
		if (value == null || value.isBlank()) {
			return null;
		}
		String v = value.strip();
		if (v.length() > max) {
			throw ComplianceException.invalid(field, "Use at most " + max + " characters");
		}
		return v;
	}
}
