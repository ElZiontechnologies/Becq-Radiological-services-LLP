package com.becq.qamanager.srf;

import java.sql.Types;
import java.util.LinkedHashMap;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;

import jakarta.mail.MessagingException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Mails an SRF to the client with its Word form attached. The wording sent last is offered the next time. */
@Service
public class SrfMail {

	/** Placeholders: {srfNo}, {name}, {site}. */
	private static final String SUBJECT = "Service Request Form {srfNo} - BECQ Radiological Services LLP";
	private static final String BODY = """
			Dear {name},

			Please find attached the Service Request Form {srfNo} for {site}.

			Kindly sign it with your authorised signature and seal, and reply to this mail with the signed copy attached (Word, PDF or a clear photo).

			Regards,
			BECQ Radiological Services LLP""";

	private static final Logger log = LoggerFactory.getLogger(SrfMail.class);

	public record Send(String to, String subject, String body) {
	}

	private final SrfService srfs;
	private final JavaMailSender sender;
	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final TransactionTemplate transaction;
	private final String host;
	private final String from;

	public SrfMail(SrfService srfs, JavaMailSender sender, JdbcClient jdbc, CrmAudit audit,
			TransactionTemplate transaction, @Value("${spring.mail.host:}") String host,
			@Value("${app.mail.from:}") String from) {
		this.srfs = srfs;
		this.sender = sender;
		this.jdbc = jdbc;
		this.audit = audit;
		this.transaction = transaction;
		this.host = host;
		this.from = from;
	}

	/** The mail as it will be offered for editing. */
	public Map<String, Object> draft(long id, SessionUser user) {
		Map<String, Object> srf = srfs.sendable(id, user);
		Map<String, Object> draft = new LinkedHashMap<>();
		draft.put("to", srf.get("emails"));
		draft.put("subject", fill(setting("srf_mail_subject", SUBJECT), srf));
		draft.put("body", fill(setting("srf_mail_body", BODY), srf));
		draft.put("configured", configured());
		return draft;
	}

	public Map<String, Object> send(long id, Send mail, SessionUser user) {
		Map<String, Object> srf = srfs.sendable(id, user);
		if (!configured()) {
			throw ApiException.invalid("to", "Email is not set up on the server yet (MAIL_HOST in .env)");
		}
		String to = Checks.required(mail.to(), 600, "to", "To");
		String[] addresses = to.split("[,;\\s]+");
		for (String address : addresses) {
			if (!SrfService.EMAIL.matcher(address).matches()) {
				throw ApiException.invalid("to", address + " is not an email address");
			}
		}
		String subject = Checks.required(mail.subject(), 200, "subject", "Subject");
		String body = Checks.required(mail.body(), 4000, "body", "Message");
		String number = (String) srf.get("srfNo");
		// The reply is matched to its SRF by the number in the subject.
		if (!subject.contains(number)) {
			throw ApiException.invalid("subject", "Keep " + number + " in the subject");
		}
		String messageId;
		try {
			var message = sender.createMimeMessage();
			var helper = new MimeMessageHelper(message, true, "UTF-8");
			helper.setFrom(from);
			helper.setTo(addresses);
			helper.setSubject(subject);
			helper.setText(body);
			helper.addAttachment(number.replaceAll("[^A-Za-z0-9-]", "-") + ".docx",
					new ByteArrayResource(SrfWord.write(srf)), SrfWord.TYPE);
			sender.send(message);
			messageId = message.getMessageID();
		}
		catch (MailException | MessagingException ex) {
			log.warn("SRF {} could not be mailed", number, ex);
			throw new ApiException(HttpStatus.BAD_GATEWAY,
					"The mail could not be sent. Check the mail settings and try again", null);
		}
		// Recorded only once the mail server has taken the message.
		transaction.executeWithoutResult((tx) -> {
			jdbc.sql("UPDATE srf SET status = 'SENT', sent_to = :to, sent_at = now(), sent_message_id = :message, version = version + 1, updated_at = now() WHERE id = :id")
				.param("id", id)
				.param("to", String.join(", ", addresses))
				.param("message", messageId, Types.VARCHAR)
				.update();
			// Which revision of the form this mail carried, so the signed reply is tied to it.
			jdbc.sql("INSERT INTO srf_mailing (srf_id, message_id, revision) SELECT id, :message, revision FROM srf WHERE id = :id")
				.param("id", id)
				.param("message", messageId, Types.VARCHAR)
				.update();
			remember("srf_mail_subject", template(subject, srf));
			remember("srf_mail_body", template(body, srf));
			audit.record(user, "SEND", "SRF", id, Map.of("srfNo", number, "to", String.join(", ", addresses)));
		});
		return Map.of("srfNo", number);
	}

	private boolean configured() {
		return !host.isBlank() && !from.isBlank();
	}

	private static String fill(String text, Map<String, Object> srf) {
		return text.replace("{srfNo}", (String) srf.get("srfNo"))
			.replace("{name}", (String) srf.get("requesterName"))
			.replace("{site}", (String) srf.get("siteName"));
	}

	/** Turns this client's details back into placeholders, so the wording fits the next one. */
	private static String template(String text, Map<String, Object> srf) {
		return text.replace((String) srf.get("srfNo"), "{srfNo}")
			.replace((String) srf.get("requesterName"), "{name}")
			.replace((String) srf.get("siteName"), "{site}");
	}

	private String setting(String key, String fallback) {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = :key")
			.param("key", key)
			.query(String.class)
			.optional()
			.orElse(fallback);
	}

	private void remember(String key, String value) {
		jdbc.sql("""
				INSERT INTO app_setting (key, value) VALUES (:key, :value)
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""")
			.param("key", key)
			.param("value", value)
			.update();
	}
}
