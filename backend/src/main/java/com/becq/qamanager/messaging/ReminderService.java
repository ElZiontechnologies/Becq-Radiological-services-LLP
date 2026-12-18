package com.becq.qamanager.messaging;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.settings.ActivityLog;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * QA reminders to clients by WhatsApp and mail, for machines picked in the ULR register or the Scheduler's renewal
 * list. Sending is queued and worked through one at a time in the background, WhatsApp spaced out and capped per
 * day, so a bulk send does not look like spam to WhatsApp.
 */
@Service
public class ReminderService {

	private static final Logger LOG = LoggerFactory.getLogger(ReminderService.class);
	private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
	static final Set<String> SENDERS = Set.of("ADMIN", "TECHNICAL_MANAGER", "ACCOUNTS");
	static final Set<String> CHANNELS = Set.of("WHATSAPP", "MAIL");
	/** Where reminders are sent from; each keeps its own templates. */
	static final Set<String> MODULES = Set.of("ULR", "RENEWAL");
	private static final int MAX_PER_SEND = 200;
	static final int WHATSAPP_PER_DAY = 200;

	public record SendRequest(String module, List<Long> equipmentIds, Map<Long, Long> itemIds, List<String> channels,
			Map<String, Long> templates) {
	}

	private static final String ROWS = """
			SELECT e.id, c.name AS institute, k.name AS contact_name,
			       COALESCE(NULLIF(k.phone, ''), c.phone) AS phone, COALESCE(NULLIF(k.email, ''), c.email) AS email,
			       e.modality, e.serial_no, last.ulr_no, last.request_no,
			       -- A machine never tested is due today, as the Scheduler shows it.
			       COALESCE(e.next_due_date, (now() AT TIME ZONE 'Asia/Kolkata')::date) AS next_due_date
			FROM equipment e
			JOIN client c ON c.id = e.client_id
			LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
			LEFT JOIN LATERAL (
			    SELECT i.ulr_no, r.request_no FROM service_request_item i JOIN service_request r ON r.id = i.request_id
			    WHERE i.equipment_id = e.id AND i.item_status = 'REPORT_ISSUED' AND i.ulr_no IS NOT NULL
			    ORDER BY coalesce(i.test_date, i.report_date) DESC NULLS LAST, i.id DESC LIMIT 1) last ON TRUE
			WHERE e.id IN (:ids)""";

	private final JdbcClient jdbc;
	private final WhatsAppClient whatsapp;
	private final JavaMailSender mail;
	private final ActivityLog activity;
	private final String mailHost;
	private final String mailFrom;
	/** When the next WhatsApp message may go: 8 to 15 seconds after the last one. */
	private volatile Instant nextWhatsApp = Instant.EPOCH;

	public ReminderService(JdbcClient jdbc, WhatsAppClient whatsapp, JavaMailSender mail, ActivityLog activity,
			@Value("${spring.mail.host:}") String mailHost, @Value("${app.mail.from:}") String mailFrom) {
		this.jdbc = jdbc;
		this.whatsapp = whatsapp;
		this.mail = mail;
		this.activity = activity;
		this.mailHost = mailHost;
		this.mailFrom = mailFrom;
	}

	static void requireSender(SessionUser me) {
		if (me == null || !SENDERS.contains(me.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role can't send reminders to clients", null);
		}
	}

	static void requireAdmin(SessionUser me) {
		if (me == null || !"ADMIN".equals(me.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can change messaging settings", null);
		}
	}

	boolean mailConfigured() {
		return !mailHost.isBlank() && !mailFrom.isBlank();
	}

	/** WhatsApp link, mail account and the QR code to scan when WhatsApp is not linked. */
	public Map<String, Object> status(SessionUser me) {
		requireAdmin(me);
		Map<String, Object> out = new LinkedHashMap<>();
		Map<String, Object> wa = whatsapp.status();
		out.put("whatsapp", wa);
		out.put("qr", "NEEDS_QR".equals(wa.get("status")) ? whatsapp.qr() : null);
		out.put("mail", Map.of("configured", mailConfigured(), "from", mailFrom));
		out.put("sentToday", jdbc.sql("SELECT count(*) FROM reminder_log WHERE channel = 'WHATSAPP' AND status = 'SENT' AND sent_at >= :day")
			.param("day", startOfToday()).query(Long.class).single());
		out.put("whatsappPerDay", WHATSAPP_PER_DAY);
		return out;
	}

	/** A module's templates, with the placeholders they may use. */
	public Map<String, Object> templates(String module, SessionUser me) {
		requireSender(me);
		return Map.of("items", jdbc.sql("SELECT id, channel, name, subject, body FROM reminder_template WHERE module = :m ORDER BY channel, name")
			.param("m", module(module)).query(JsonRow.MAPPER).list(), "placeholders", ReminderText.PLACEHOLDERS);
	}

	public record TemplateForm(String module, String channel, String name, String subject, String body) {
	}

	/** Saves a template of a module; edited from that module's own page by the people who send its reminders. */
	@Transactional
	public Map<String, Object> saveTemplate(Long id, TemplateForm f, SessionUser me) {
		requireSender(me);
		String channel = f.channel();
		if (channel == null || !CHANNELS.contains(channel)) {
			throw ApiException.invalid("channel", "Choose WhatsApp or mail");
		}
		String name = text(f.name(), 80, "name");
		String body = text(f.body(), 4000, "body");
		if (name.isEmpty() || body.isEmpty()) {
			throw ApiException.invalid(name.isEmpty() ? "name" : "body", "Enter the template's name and message");
		}
		String subject = "MAIL".equals(channel) ? text(f.subject(), 200, "subject") : "";
		long saved = id == null
				? jdbc.sql("INSERT INTO reminder_template (module, channel, name, subject, body) VALUES (:m, :c, :n, :s, :b) RETURNING id")
					.param("m", module(f.module())).param("c", channel).param("n", name).param("s", subject).param("b", body)
					.query(Long.class).single()
				: updateTemplate(id, name, subject, body);
		activity.record(me, "Saved reminder template \"" + name + "\" (" + channel.toLowerCase() + ")");
		return Map.of("id", saved);
	}

	private long updateTemplate(long id, String name, String subject, String body) {
		if (jdbc.sql("UPDATE reminder_template SET name = :n, subject = :s, body = :b, updated_at = now() WHERE id = :id")
			.param("n", name).param("s", subject).param("b", body).param("id", id).update() == 0) {
			throw ApiException.notFound("Template not found");
		}
		return id;
	}

	/** The message exactly as it would be sent to one machine's contact. */
	public Map<String, Object> preview(String module, long equipmentId, String channel, Long templateId, SessionUser me) {
		requireSender(me);
		ReminderText.Row row = rows(List.of(equipmentId)).stream().findFirst()
			.orElseThrow(() -> ApiException.notFound("Machine not found"));
		Map<String, Object> t = template(module(module), channel, templateId);
		Map<String, String> v = ReminderText.values(row, LocalDate.now(INDIA));
		String to = "WHATSAPP".equals(channel) ? mobile(row.phone()) : email(row.email());
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("to", to);
		out.put("toProblem", to == null ? ("WHATSAPP".equals(channel) ? "No mobile number on record for this client" : "No email on record for this client") : null);
		out.put("subject", ReminderText.fill((String) t.get("subject"), v));
		out.put("body", ReminderText.fill((String) t.get("body"), v));
		return out;
	}

	/** Queues reminders for the machines and channels chosen. Machines with no number or mail are skipped and listed. */
	@Transactional
	public Map<String, Object> send(SendRequest r, SessionUser me) {
		requireSender(me);
		List<Long> ids = r.equipmentIds() == null ? List.of() : r.equipmentIds().stream().distinct().toList();
		if (ids.isEmpty() || ids.size() > MAX_PER_SEND) {
			throw ApiException.invalid("equipmentIds", "Pick between 1 and " + MAX_PER_SEND + " machines");
		}
		List<String> channels = r.channels() == null ? List.of() : r.channels().stream().filter((c) -> c != null && CHANNELS.contains(c)).distinct().toList();
		if (channels.isEmpty()) {
			throw ApiException.invalid("channels", "Choose WhatsApp, mail or both");
		}
		UUID batch = UUID.randomUUID();
		LocalDate today = LocalDate.now(INDIA);
		int queued = 0;
		int skipped = 0;
		for (String channel : channels) {
			Map<String, Object> t = template(module(r.module()), channel, r.templates() == null ? null : r.templates().get(channel));
			for (ReminderText.Row row : rows(ids)) {
				Map<String, String> v = ReminderText.values(row, today);
				String to = "WHATSAPP".equals(channel) ? mobile(row.phone()) : email(row.email());
				boolean skip = to == null || ("MAIL".equals(channel) && !mailConfigured());
				String error = to == null ? ("WHATSAPP".equals(channel) ? "No mobile number on record" : "No email on record")
						: skip ? "Mail is not set up on this server" : "";
				jdbc.sql("""
						INSERT INTO reminder_log (batch_id, equipment_id, item_id, channel, recipient, subject, body, status, error, sent_by)
						VALUES (:batch, :eq, :item, :channel, :to, :subject, :body, :status, :error, :me)""")
					.param("batch", batch)
					.param("eq", row.equipmentId())
					.param("item", r.itemIds() == null ? null : r.itemIds().get(row.equipmentId()))
					.param("channel", channel)
					.param("to", to == null ? "" : to)
					.param("subject", ReminderText.fill((String) t.get("subject"), v))
					.param("body", ReminderText.fill((String) t.get("body"), v))
					.param("status", skip ? "SKIPPED" : "QUEUED")
					.param("error", error)
					.param("me", me.id())
					.update();
				if (skip) {
					skipped++;
				}
				else {
					queued++;
				}
			}
		}
		activity.record(me, "Queued " + queued + " reminder" + (queued == 1 ? "" : "s") + " (" + String.join(" + ", channels).toLowerCase()
				+ ") for " + ids.size() + " machine" + (ids.size() == 1 ? "" : "s"));
		return Map.of("batchId", batch, "queued", queued, "skipped", skipped);
	}

	public Map<String, Object> batch(UUID id, SessionUser me) {
		requireSender(me);
		List<Map<String, Object>> items = jdbc.sql("""
				SELECT l.id, l.equipment_id AS "equipmentId", l.channel, l.recipient, l.status, l.error, l.sent_at AS "sentAt",
				       c.name AS institute, e.serial_no AS "serialNo"
				FROM reminder_log l JOIN equipment e ON e.id = l.equipment_id JOIN client c ON c.id = e.client_id
				WHERE l.batch_id = :id ORDER BY l.id""")
			.param("id", id).query(JsonRow.MAPPER).list();
		if (items.isEmpty()) {
			throw ApiException.notFound("Nothing was sent in this batch");
		}
		return Map.of("items", items);
	}

	/** Puts the failed reminders of a batch back in the queue. */
	@Transactional
	public Map<String, Object> retry(UUID id, SessionUser me) {
		requireSender(me);
		int n = jdbc.sql("UPDATE reminder_log SET status = 'QUEUED', error = '' WHERE batch_id = :id AND status = 'FAILED'")
			.param("id", id).update();
		return Map.of("queued", n);
	}

	/** When each machine was last reminded, and how. */
	public Map<Long, Map<String, Object>> last(Collection<Long> equipmentIds, SessionUser me) {
		requireSender(me);
		Map<Long, Map<String, Object>> out = new LinkedHashMap<>();
		if (equipmentIds.isEmpty()) {
			return out;
		}
		jdbc.sql("""
				SELECT DISTINCT ON (equipment_id) equipment_id, channel, sent_at FROM reminder_log
				WHERE equipment_id IN (:ids) AND status = 'SENT' ORDER BY equipment_id, sent_at DESC""")
			.param("ids", equipmentIds)
			.query((rs, n) -> out.put(rs.getLong("equipment_id"), Map.of("channel", rs.getString("channel"),
					"sentAt", rs.getObject("sent_at", java.time.OffsetDateTime.class))))
			.list();
		return out;
	}

	/** Sends a test message, so the set-up can be checked before reminders go to clients. */
	public void test(String channel, String to, SessionUser me) {
		requireAdmin(me);
		String text = "Test message from BECQ QA Manager. Reminders are set up correctly.";
		if ("WHATSAPP".equals(channel)) {
			String mobile = mobile(to);
			if (mobile == null) {
				throw ApiException.invalid("to", "Enter a 10-digit mobile number");
			}
			try {
				whatsapp.send(mobile, text);
			}
			catch (WhatsAppClient.SendFailed ex) {
				throw ApiException.invalid("to", ex.getMessage());
			}
		}
		else {
			String address = email(to);
			if (address == null) {
				throw ApiException.invalid("to", "Enter an email address");
			}
			if (!mailConfigured()) {
				throw ApiException.invalid("to", "Mail is not set up on this server (MAIL_HOST and MAIL_USERNAME)");
			}
			sendMail(address, "BECQ QA Manager – test message", text);
		}
	}

	/** Works through the queue: every mail at once, and WhatsApp messages spaced out and capped per day. */
	@Scheduled(initialDelay = 20, fixedDelay = 3, timeUnit = TimeUnit.SECONDS)
	public void work() {
		Map<String, Object> next = jdbc.sql("""
				SELECT id, channel, recipient, subject, body FROM reminder_log
				WHERE status = 'QUEUED' AND (channel = 'MAIL' OR :waReady)
				ORDER BY created_at, id LIMIT 1""")
			.param("waReady", Instant.now().isAfter(nextWhatsApp) && whatsappSentToday() < WHATSAPP_PER_DAY)
			.query(JsonRow.MAPPER).optional().orElse(null);
		if (next == null) {
			return;
		}
		long id = ((Number) next.get("id")).longValue();
		String channel = (String) next.get("channel");
		try {
			if ("WHATSAPP".equals(channel)) {
				nextWhatsApp = Instant.now().plusSeconds(ThreadLocalRandom.current().nextInt(8, 16));
				whatsapp.send((String) next.get("recipient"), (String) next.get("body"));
			}
			else {
				sendMail((String) next.get("recipient"), (String) next.get("subject"), (String) next.get("body"));
			}
			jdbc.sql("UPDATE reminder_log SET status = 'SENT', sent_at = now(), error = '' WHERE id = :id").param("id", id).update();
		}
		catch (RuntimeException ex) {
			String reason = ex instanceof WhatsAppClient.SendFailed ? ex.getMessage() : "Could not send: " + ex.getMessage();
			LOG.warn("Reminder {} ({}) failed: {}", id, channel, reason);
			jdbc.sql("UPDATE reminder_log SET status = 'FAILED', error = :error WHERE id = :id")
				.param("error", reason.length() > 300 ? reason.substring(0, 300) : reason).param("id", id).update();
		}
	}

	private long whatsappSentToday() {
		return jdbc.sql("SELECT count(*) FROM reminder_log WHERE channel = 'WHATSAPP' AND status = 'SENT' AND sent_at >= :day")
			.param("day", startOfToday()).query(Long.class).single();
	}

	private static java.time.OffsetDateTime startOfToday() {
		return LocalDate.now(INDIA).atStartOfDay(INDIA).toOffsetDateTime();
	}

	private void sendMail(String to, String subject, String body) {
		try {
			var message = mail.createMimeMessage();
			var helper = new MimeMessageHelper(message, false, "UTF-8");
			helper.setFrom(mailFrom);
			helper.setTo(to);
			helper.setSubject(subject);
			helper.setText(body);
			mail.send(message);
		}
		catch (jakarta.mail.MessagingException ex) {
			throw new IllegalStateException(ex.getMessage(), ex);
		}
	}

	/** The chosen template of the module, or its first one for the channel when none is chosen. */
	private Map<String, Object> template(String module, String channel, Long id) {
		if (channel == null || !CHANNELS.contains(channel)) {
			throw ApiException.invalid("channel", "Choose WhatsApp or mail");
		}
		return jdbc.sql("""
				SELECT subject, body FROM reminder_template
				WHERE module = :m AND channel = :c AND (CAST(:id AS bigint) IS NULL OR id = :id) ORDER BY id LIMIT 1""")
			.param("m", module).param("c", channel).param("id", id).query(JsonRow.MAPPER).optional()
			.orElseThrow(() -> ApiException.invalid("templates", "No " + channel.toLowerCase() + " template found"));
	}

	private List<ReminderText.Row> rows(List<Long> ids) {
		return new ArrayList<>(jdbc.sql(ROWS).param("ids", ids)
			.query((rs, n) -> new ReminderText.Row(rs.getLong("id"), rs.getString("institute"), rs.getString("contact_name"),
					rs.getString("phone"), rs.getString("email"), rs.getString("modality"), rs.getString("serial_no"),
					rs.getString("ulr_no"), rs.getString("request_no"), rs.getObject("next_due_date", LocalDate.class)))
			.list());
	}

	/** An Indian mobile with its country code (98430 12345 → 919843012345), or null when there is none. */
	static String mobile(String phone) {
		String d = phone == null ? "" : phone.replaceAll("\\D", "");
		if (d.length() == 11 && d.startsWith("0")) {
			d = d.substring(1);
		}
		if (d.length() == 10) {
			d = "91" + d;
		}
		return d.length() >= 11 && d.length() <= 15 ? d : null;
	}

	static String module(String value) {
		if (value == null || !MODULES.contains(value)) {
			throw ApiException.invalid("module", "Unknown module");
		}
		return value;
	}

	static String email(String value) {
		String e = value == null ? "" : value.trim();
		return e.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+") ? e : null;
	}

	private static String text(String value, int max, String field) {
		String text = value == null ? "" : value.trim();
		if (text.length() > max) {
			throw ApiException.invalid(field, "Keep this under " + (max + 1) + " characters");
		}
		return text;
	}
}
