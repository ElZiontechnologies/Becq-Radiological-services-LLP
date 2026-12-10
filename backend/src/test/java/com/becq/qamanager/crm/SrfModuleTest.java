package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.srf.SrfController;
import com.becq.qamanager.srf.SrfForm;
import com.becq.qamanager.srf.SrfMail;
import com.becq.qamanager.srf.SrfService;

import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@TestPropertySource(properties = { "spring.mail.host=localhost", "app.mail.from=office@example.com" })
class SrfModuleTest extends CrmIntegrationTest {

	@Autowired
	SrfService srfs;

	@Autowired
	SrfController controller;

	@MockitoBean
	JavaMailSender sender;

	@Test
	void sendingMailsThePdfAndMarksItSent() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		var draft = controller.draft(id, accounts);
		assertThat((String) draft.get("subject")).contains("BRS/RN/0001");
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
				List.of(new SrfForm.Capability("AERB_APPROVAL", true, "TN-101377")), 1);
	}

	@Test
	void numbersRunOnAndADraftCanBeEdited() {
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		assertThat(srfs.create(form("a@example.com", "S1"), accounts)).containsEntry("srfNo", "BRS/RN/0002");
		srfs.update(id, form("a@example.com, b@example.com", "S1", "S2"), accounts);
		assertThat(srfs.get(id, viewer)).containsEntry("srfNo", "BRS/RN/0001")
			.containsEntry("emails", "a@example.com, b@example.com")
			.containsEntry("canEdit", false);
		assertThat(srfs.defaults(admin)).containsEntry("srfNo", "BRS/RN/0003").containsEntry("conformityText", "c");
	}

	@Test
	void theFormPrintsAsAPdf() throws Exception {
		long id = (long) srfs.create(form("a@example.com", "MH4326P0037"), accounts).get("id");
		byte[] pdf = controller.pdf(id, viewer).getBody();
		PdfReader reader = new PdfReader(pdf);
		assertThat(new PdfTextExtractor(reader).getTextFromPage(1)).contains("BRS/RN/0001", "MH4326P0037",
				"Sushrutha Hospital", "TN-101377");
		Files.write(Path.of("target", "srf-sample.pdf"), pdf);
	}

	@Test
	void theClientsSignatureLandsInTheSignBox() throws Exception {
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		String png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
		byte[] pdf = java.util.Base64.getDecoder()
			.decode((String) controller.signingPreview(id, new com.becq.qamanager.srf.SigningPreview("Dr Rao", "Administrator", png), accounts).get("pdf"));
		assertThat(new PdfTextExtractor(new PdfReader(pdf)).getTextFromPage(1)).contains("Dr Rao", "Administrator", "Electronically signed");
		assertThatThrownBy(() -> controller.signingPreview(id, new com.becq.qamanager.srf.SigningPreview("Dr Rao", "Admin", "data:text/html;base64,AAAA"), accounts))
			.isInstanceOf(ApiException.class);
	}

	@Test
	void badInputAndTheWrongRoleAreRefused() {
		assertThatThrownBy(() -> srfs.create(form("nope", "S1"), accounts)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> srfs.create(form("a@example.com", "S-1", "s 1"), accounts))
			.hasMessageContaining("twice");
		assertThatThrownBy(() -> srfs.create(form("a@example.com", "S1"), viewer)).isInstanceOf(ApiException.class);
	}
}
