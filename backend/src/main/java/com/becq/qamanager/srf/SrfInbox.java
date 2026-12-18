package com.becq.qamanager.srf;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Properties;
import java.util.stream.Stream;
import java.util.concurrent.TimeUnit;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.files.FileType;
import com.becq.qamanager.crm.common.ApiException;

import jakarta.mail.Address;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeUtility;
import jakarta.mail.search.AndTerm;
import jakarta.mail.search.OrTerm;
import jakarta.mail.search.ComparisonTerm;
import jakarta.mail.search.ReceivedDateTerm;
import jakarta.mail.search.SubjectTerm;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Reads the office inbox for clients' replies to a sent SRF and keeps the attached signed copy with it. Mail is only
 * read: nothing in the inbox is marked, moved or deleted.
 */
@Service
public class SrfInbox {

	private static final Logger log = LoggerFactory.getLogger(SrfInbox.class);
	private static final int LARGEST = 10 * 1024 * 1024;

	/** A reply is waited for on these. */
	private record Waiting(long id, String srfNo, String sentTo, Instant sentAt, String messageId) {
	}

	private record Attachment(String name, String type, byte[] content) {
	}

	public record ReplyFile(String name, String type, byte[] content) {
	}

	private final JdbcClient jdbc;
	private final TransactionTemplate transaction;
	private final SrfService srfs;
	private final String host;
	private final String username;
	private final String password;

	public SrfInbox(JdbcClient jdbc, TransactionTemplate transaction, SrfService srfs,
			@Value("${app.mail.imap-host:}") String host, @Value("${spring.mail.username:}") String username,
			@Value("${spring.mail.password:}") String password) {
		this.jdbc = jdbc;
		this.transaction = transaction;
		this.srfs = srfs;
		this.host = host;
		this.username = username;
		this.password = password;
	}

	@Scheduled(initialDelay = 20, fixedDelay = 20, timeUnit = TimeUnit.SECONDS)
	void checkRegularly() {
		try {
			check(new LinkedHashSet<>());
		}
		catch (MessagingException | IOException ex) {
			log.warn("The inbox could not be read for SRF replies", ex);
		}
	}

	/** The "Check replies" button. */
	public Map<String, Object> checkNow(SessionUser user) {
		srfs.requireEdit(user);
		if (!configured()) {
			throw ApiException.invalid("mail", "Email is not set up on the server yet (MAIL_ values in .env)");
		}
		try {
			Set<String> left = new LinkedHashSet<>();
			int found = check(left);
			return Map.of("found", found, "left", left);
		}
		catch (MessagingException | IOException ex) {
			log.warn("The inbox could not be read for SRF replies", ex);
			throw new ApiException(HttpStatus.BAD_GATEWAY, "The inbox could not be read. Check the mail settings", null);
		}
	}

	private boolean configured() {
		return !host.isBlank() && !username.isBlank() && !password.isBlank();
	}

	private synchronized int check(Set<String> left) throws MessagingException, IOException {
		List<Waiting> waiting = waiting();
		if (!configured() || waiting.isEmpty()) {
			return 0;
		}
		Properties settings = new Properties();
		settings.put("mail.imaps.peek", "true");
		settings.put("mail.imaps.connectiontimeout", "10000");
		settings.put("mail.imaps.timeout", "30000");
		settings.put("mail.imaps.ssl.checkserveridentity", "true");
		int found = 0;
		try (Store store = Session.getInstance(settings).getStore("imaps")) {
			store.connect(host, username, password);
			try (Folder inbox = store.getFolder("INBOX")) {
				inbox.open(Folder.READ_ONLY);
				for (Waiting srf : waiting) {
					Date since = Date.from(srf.sentAt().minus(1, ChronoUnit.DAYS));
					for (Message message : inbox.search(new AndTerm(new OrTerm(new SubjectTerm(srf.srfNo()), new SubjectTerm(withoutYear(srf.srfNo()))),
							new ReceivedDateTerm(ComparisonTerm.GE, since)))) {
						int taken = take(message);
						found += taken;
						String why = taken == 0 ? whyLeft(message, srf.id()) : null;
						if (why != null) {
							left.add(why);
						}
					}
				}
			}
		}
		return found;
	}

	private List<Waiting> waiting() {
		return jdbc.sql("""
				SELECT id, srf_no, coalesce(sent_to, emails) AS sent_to, coalesce(sent_at, updated_at) AS sent_at,
				       sent_message_id
				FROM srf WHERE status IN ('SENT', 'RECEIVED', 'RETURNED') ORDER BY sent_at DESC NULLS LAST, id DESC""")
			.query((rs, n) -> new Waiting(rs.getLong("id"), rs.getString("srf_no"), rs.getString("sent_to"),
					rs.getTimestamp("sent_at").toInstant(), rs.getString("sent_message_id")))
			.list();
	}

	/**
	 * Keeps the files of one mail if it is a reply, from an address the SRF was sent to, with its number in the
	 * subject. Of several forms with the hospital's number, the one sent last takes it. Answers how many files were new.
	 */
	public int take(Message message) throws MessagingException, IOException {
		String subject = message.getSubject();
		String[] inReplyTo = message.getHeader("In-Reply-To");
		Address[] from = message.getFrom();
		if (subject == null || inReplyTo == null || from == null || from.length == 0) {
			return 0;
		}
		String sender = ((InternetAddress) from[0]).getAddress();
		String[] ids = message.getHeader("Message-ID");
		if (sender == null || ids == null) {
			return 0;
		}
		List<Waiting> matching = waiting().stream()
			.filter((w) -> names(subject, w))
			.filter((w) -> sentTo(w, sender))
			.toList();
		Waiting srf = matching.stream()
			.filter((w) -> w.messageId() != null && w.messageId().equals(inReplyTo[0].strip()))
			.findFirst()
			.orElse(matching.isEmpty() ? null : matching.get(0));
		if (srf == null) {
			return 0;
		}
		// A mail already taken, for this or an earlier form of the hospital, is not taken again.
		if (jdbc.sql("SELECT count(*) FROM srf_reply_file WHERE message_id = :m")
			.param("m", ids[0])
			.query(Integer.class)
			.single() > 0) {
			return 0;
		}
		List<Attachment> files = new ArrayList<>();
		collect(message, files);
		if (files.isEmpty()) {
			return 0;
		}
		Date received = message.getReceivedDate() != null ? message.getReceivedDate() : new Date();
		transaction.executeWithoutResult((tx) -> {
			// The revision the reply answers: that of the mail it replies to, else the form as last sent (a sent form
			// that is changed becomes a draft, so its replies are no longer awaited until it is sent again).
			int revision = jdbc.sql("""
					SELECT coalesce((SELECT m.revision FROM srf_mailing m WHERE m.srf_id = s.id AND m.message_id = :replyTo
					                 ORDER BY m.id DESC LIMIT 1), s.revision)
					FROM srf s WHERE s.id = :srf""")
				.param("replyTo", inReplyTo[0].strip())
				.param("srf", srf.id())
				.query(Integer.class)
				.single();
			for (Attachment file : files) {
				jdbc.sql("""
						INSERT INTO srf_reply_file (srf_id, message_id, from_email, file_name, content_type, content, received_at,
						                            revision)
						VALUES (:srf, :message, :from, :name, :type, :content, :at, :revision)""")
					.param("srf", srf.id())
					.param("message", ids[0])
					.param("from", sender)
					.param("name", file.name())
					.param("type", file.type())
					.param("content", file.content())
					.param("at", new Timestamp(received.getTime()))
					.param("revision", revision)
					.update();
			}
			jdbc.sql("""
					UPDATE srf SET status = 'RECEIVED', version = version + 1, updated_at = now()
					WHERE id = :id AND status IN ('SENT', 'RETURNED')""").param("id", srf.id()).update();
		});
		return files.size();
	}

	private static boolean names(String subject, Waiting srf) {
		String upper = subject.toUpperCase(Locale.ROOT);
		return Stream.of(srf.srfNo(), withoutYear(srf.srfNo()))
			.anyMatch((no) -> upper.contains(no.toUpperCase(Locale.ROOT)));
	}

	private static boolean sentTo(Waiting srf, String address) {
		return Arrays.stream(srf.sentTo().split("[,;\\s]+")).anyMatch(address::equalsIgnoreCase);
	}

	/** Why a mail that quotes this SRF was left in the inbox, to tell the office; null when there is nothing to say. */
	String whyLeft(Message message, long srfId) throws MessagingException, IOException {
		Address[] from = message.getFrom();
		String[] ids = message.getHeader("Message-ID");
		Waiting srf = waiting().stream().filter((w) -> w.id() == srfId).findFirst().orElse(null);
		if (srf == null || from == null || from.length == 0 || ids == null) {
			return null;
		}
		String sender = ((InternetAddress) from[0]).getAddress();
		if (sender == null || sender.equalsIgnoreCase(username) || jdbc
			.sql("SELECT count(*) FROM srf_reply_file WHERE message_id = :m")
			.param("m", ids[0])
			.query(Integer.class)
			.single() > 0) {
			return null;
		}
		List<Attachment> files = new ArrayList<>();
		collect(message, files);
		String reason = !sentTo(srf, sender) ? "it was not sent from an address the SRF was mailed to"
				: message.getHeader("In-Reply-To") == null ? "it was not sent with Reply"
						: files.isEmpty() ? "no Word, PDF or photo is attached" : null;
		return reason == null ? null : srf.srfNo() + ": a mail from " + sender + " was not taken, because " + reason;
	}

	/** Forms mailed while the number had no year are answered with that number in the subject. */
	private static String withoutYear(String number) {
		return number.replaceFirst("^BRS/[0-9]{2}/RN/", "BRS/RN/");
	}

	/** The signed copy is a Word, PDF or photo attachment; pictures inside a mail signature are not. */
	private static void collect(Part part, List<Attachment> found) throws MessagingException, IOException {
		if (part.isMimeType("multipart/*")) {
			Multipart parts = (Multipart) part.getContent();
			for (int i = 0; i < parts.getCount(); i++) {
				collect(parts.getBodyPart(i), found);
			}
			return;
		}
		if (part.getFileName() == null || found.size() >= 5) {
			return;
		}
		String name = MimeUtility.decodeText(part.getFileName()).replaceAll("[\\\\/\\p{Cntrl}]", "_");
		if (name.length() > 200) {
			name = name.substring(name.length() - 200);
		}
		String type = typeOf(name);
		if (type == null || type.startsWith("image/") && !Part.ATTACHMENT.equalsIgnoreCase(part.getDisposition())) {
			return;
		}
		try (InputStream in = part.getInputStream()) {
			byte[] content = in.readNBytes(LARGEST + 1);
			if (content.length > 0 && content.length <= LARGEST && holds(type, content)) {
				found.add(new Attachment(name, type, content));
			}
		}
	}

	/** A signed copy is a Word, PDF or photo file; null for any other. */
	static String typeOf(String name) {
		String lower = name.toLowerCase(Locale.ROOT);
		return lower.endsWith(".pdf") ? "application/pdf"
				: lower.endsWith(".docx") ? SrfWord.TYPE
						: lower.endsWith(".png") ? "image/png"
								: lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg" : null;
	}

	/** The content is of the type its name gives it. A scanner may write a few bytes before a PDF's own header. */
	static boolean holds(String type, byte[] content) {
		return switch (type) {
			case "application/pdf" -> contains(content, "%PDF-", 1024);
			case SrfWord.TYPE -> content.length > 4 && content[0] == 'P' && content[1] == 'K'
					&& contains(content, "word/document.xml", content.length);
			default -> FileType.detect(content).map(FileType::contentType).filter(type::equals).isPresent();
		};
	}

	private static boolean contains(byte[] content, String text, int within) {
		return new String(content, 0, Math.min(content.length, within), StandardCharsets.ISO_8859_1).contains(text);
	}

	public ReplyFile file(long srfId, long fileId, SessionUser user) {
		srfs.get(srfId, user);
		return jdbc.sql("SELECT file_name, content_type, content FROM srf_reply_file WHERE id = :id AND srf_id = :srf")
			.param("id", fileId)
			.param("srf", srfId)
			.query((rs, n) -> new ReplyFile(rs.getString("file_name"), rs.getString("content_type"),
					rs.getBytes("content")))
			.optional()
			.orElseThrow(() -> ApiException.notFound("File not found"));
	}
}
