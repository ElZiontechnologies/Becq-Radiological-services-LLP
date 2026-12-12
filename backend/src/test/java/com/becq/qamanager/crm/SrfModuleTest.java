package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipInputStream;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.srf.SrfController;
import com.becq.qamanager.srf.SrfForm;
import com.becq.qamanager.srf.SrfInbox;
import com.becq.qamanager.srf.SrfMail;
import com.becq.qamanager.srf.SrfService;

import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;

import jakarta.activation.DataHandler;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@TestPropertySource(properties = { "spring.mail.host=localhost", "app.mail.from=office@example.com", "app.mail.imap-host=" })
class SrfModuleTest extends CrmIntegrationTest {

	@Autowired
	SrfService srfs;

	@Autowired
	SrfController controller;

	@MockitoBean
	JavaMailSender sender;

	@Test
	void sendingMailsTheFormAndMarksItSent() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		var draft = controller.draft(id, accounts);
		assertThat((String) draft.get("subject")).contains("BRS/26/RN/0001");
		var mail = new SrfMail.Send("a@example.com", (String) draft.get("subject"), "Dear AGFA, please sign.");
		controller.send(id, mail, accounts);
		Mockito.verify(sender).send(Mockito.any(MimeMessage.class));
		assertThat(srfs.get(id, accounts)).containsEntry("status", "SENT");
		// The wording is offered again, with the next client's details in it.
		long next = (long) srfs.create(form("b@example.com", "S2"), accounts).get("id");
		assertThat(controller.draft(next, accounts)).containsEntry("body", "Dear AGFA, please sign.");
		assertThatThrownBy(() -> controller.send(id, mail, viewer)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> controller.send(next, mail, accounts)).hasMessageContaining("subject");
	}

	@Test
	void everyFormOfAHospitalCarriesItsOneNumber() {
		long client = jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, city, state, state_code)
				VALUES ('SRF-T1', 'Srf Test Hospital', 'srf test hospital', 'HOSPITAL', 'Chennai', 'Tamil Nadu', '33')
				RETURNING id""").query(Long.class).single();
		SrfForm f = form("a@example.com", "S1");
		SrfForm mine = new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(),
				f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), 1, client);
		Object number = srfs.create(mine, accounts).get("srfNo");
		assertThat(srfs.create(mine, accounts)).containsEntry("srfNo", number);
		jdbc.sql("TRUNCATE srf, srf_equipment, srf_capability CASCADE").update();
		jdbc.sql("DELETE FROM client WHERE id = :id").param("id", client).update();
	}

	@Test
	void theFormIsFilledIntoTheWordDocument() throws Exception {
		long id = (long) srfs.create(form("a@example.com", "MH4326P0037", "SECOND-2"), accounts).get("id");
		byte[] docx = controller.word(id, viewer).getBody();
		Files.write(Path.of("target", "srf-sample.docx"), docx);
		try (var zip = new ZipInputStream(new ByteArrayInputStream(docx))) {
			for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
				if ("word/document.xml".equals(entry.getName())) {
					assertThat(new String(zip.readAllBytes(), StandardCharsets.UTF_8))
						.contains("BRS/26/RN/0001", "MH4326P0037", "SECOND-2", "Sushrutha Hospital", "TN-101377")
						.doesNotContain("AGFA Healthcare", "17-02923");
					return;
				}
			}
		}
		throw new AssertionError("No document in the file");
	}

	@Autowired
	SrfInbox inbox;

	@Test
	void aReplyFromTheClientIsKeptAndVerified() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		controller.send(id, new SrfMail.Send("a@example.com", "SRF BRS/26/RN/0001", "Please sign"), accounts);

		assertThat(inbox.take(reply("stranger@example.com", "<1@x>"))).isZero();
		assertThat(inbox.take(reply("A@example.com", "<2@x>"))).isEqualTo(1);
		assertThat(inbox.take(reply("a@example.com", "<2@x>"))).isZero();

		var srf = srfs.get(id, accounts);
		assertThat(srf).containsEntry("status", "RECEIVED").containsEntry("canVerify", true);
		controller.verify(id, accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "SIGNED");
	}

	@Test
	void aWrongReplyIsRejectedACorrectedFormIsSentAgainAndAMistakeCancelled() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		var mail = new SrfMail.Send("a@example.com", "SRF BRS/26/RN/0001", "Please sign");
		controller.send(id, mail, accounts);
		assertThat(inbox.take(reply("a@example.com", "<1@x>"))).isEqualTo(1);
		controller.reject(id, accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "SENT");
		// The rejected mail is not taken a second time.
		assertThat(inbox.take(reply("a@example.com", "<1@x>"))).isZero();

		assertThat(inbox.take(reply("a@example.com", "<2@x>"))).isEqualTo(1);
		int version = (int) srfs.get(id, accounts).get("version");
		SrfForm f = form("a@example.com", "S1", "S2");
		srfs.update(id, new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(),
				f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), version, null), accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "DRAFT");

		assertThatThrownBy(() -> controller.delete(id, accounts)).hasMessageContaining("cancelled");
		controller.cancel(id, accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "CANCELLED").containsEntry("canSend", false);
		assertThatThrownBy(() -> controller.cancel(id, viewer)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> controller.delete(id, viewer)).isInstanceOf(ApiException.class);
		controller.delete(id, accounts);
		assertThatThrownBy(() -> srfs.get(id, accounts)).hasMessageContaining("not found");
	}

	private static MimeMessage reply(String from, String messageId) throws Exception {
		var body = new MimeBodyPart();
		body.setText("Signed copy attached");
		var file = new MimeBodyPart();
		file.setDataHandler(new DataHandler(new ByteArrayDataSource(new byte[] { 1, 2, 3 }, "application/pdf")));
		file.setFileName("signed.pdf");
		file.setDisposition("attachment");
		var message = new MimeMessage((Session) null) {
			@Override
			protected void updateMessageID() throws MessagingException {
				setHeader("Message-ID", messageId);
			}
		};
		message.setFrom(from);
		message.setSubject("Re: SRF BRS/26/RN/0001");
		message.setHeader("In-Reply-To", "<sent@x>");
		message.setContent(new MimeMultipart(body, file));
		message.saveChanges();
		return message;
	}

	@BeforeEach
	void noForms() {
		jdbc.sql("DELETE FROM app_setting WHERE key LIKE 'srf_mail_%'").update();
		jdbc.sql("TRUNCATE srf, srf_equipment, srf_capability RESTART IDENTITY CASCADE").update();
	}

	private static SrfForm form(String emails, String... serials) {
		return new SrfForm(null, TODAY, "AGFA", "Thane", "Sushrutha Hospital", "Bengaluru", emails, "c", "d",
				List.of(serials).stream()
					.map((s) -> new SrfForm.Equipment("Radiography (Fixed)", "Skanray", "DR 400i", s, "2 Years", ""))
					.toList(),
				List.of(new SrfForm.Capability("AERB_APPROVAL", true, "TN-101377")), 1, null);
	}

	@Test
	void numbersRunOnAndADraftCanBeEdited() {
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		assertThat(srfs.create(form("a@example.com", "S1"), accounts)).containsEntry("srfNo", "BRS/26/RN/0002");
		srfs.update(id, form("a@example.com, b@example.com", "S1", "S2"), accounts);
		assertThat(srfs.get(id, viewer)).containsEntry("srfNo", "BRS/26/RN/0001")
			.containsEntry("emails", "a@example.com, b@example.com")
			.containsEntry("canEdit", false);
		assertThat(srfs.defaults(admin)).containsEntry("srfNo", "BRS/26/RN/0003").containsEntry("conformityText", "c");
	}

	@Test
	void theFormPrintsAsAPdf() throws Exception {
		long id = (long) srfs.create(form("a@example.com", "MH4326P0037"), accounts).get("id");
		byte[] pdf = controller.pdf(id, viewer).getBody();
		PdfReader reader = new PdfReader(pdf);
		assertThat(new PdfTextExtractor(reader).getTextFromPage(1)).contains("BRS/26/RN/0001", "MH4326P0037",
				"Sushrutha Hospital", "TN-101377");
		Files.write(Path.of("target", "srf-sample.pdf"), pdf);
	}

	@Test
	void badInputAndTheWrongRoleAreRefused() {
		assertThatThrownBy(() -> srfs.create(form("nope", "S1"), accounts)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> srfs.create(form("a@example.com", "S-1", "s 1"), accounts))
			.hasMessageContaining("twice");
		assertThatThrownBy(() -> srfs.create(form("a@example.com", "S1"), viewer)).isInstanceOf(ApiException.class);
	}
}
