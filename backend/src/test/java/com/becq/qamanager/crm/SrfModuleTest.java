package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.zip.ZipInputStream;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.ReasonBody;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@TestPropertySource(properties = { "spring.mail.host=localhost", "app.mail.from=office@example.com", "app.mail.imap-host=" })
class SrfModuleTest extends CrmIntegrationTest {

	@Autowired
	SrfService srfs;

	@Autowired
	SrfController controller;

	@Autowired
	com.becq.qamanager.crm.service.QaReportHook hook;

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
	void aReplyFromTheClientIsKeptReviewedAndItsApprovalMakesThePendingWork() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long hospital = client("Sushrutha Hospital");
		long first = machine(hospital, "S1", null);
		long second = machine(hospital, "S 2", null);
		long id = (long) srfs.create(form(hospital, "a@example.com", "S1", "s2"), accounts).get("id");
		String number = (String) srfs.get(id, accounts).get("srfNo");
		controller.send(id, new SrfMail.Send("a@example.com", "SRF " + number, "Please sign"), accounts);
		assertThat(count("service_request")).isZero();

		assertThat(inbox.take(reply("stranger@example.com", "<1@x>", number))).isZero();
		assertThat(inbox.take(reply("A@example.com", "<2@x>", number))).isEqualTo(1);
		assertThat(inbox.take(reply("a@example.com", "<2@x>", number))).isZero();

		assertThat(srfs.get(id, accounts)).containsEntry("status", "RECEIVED").containsEntry("canReview", true)
			.containsEntry("canApprove", true);
		// No pending work until the signed copy is approved.
		assertThat(count("service_request")).isZero();
		controller.review(id, accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "UNDER_REVIEW").containsEntry("canApprove", true)
			.containsEntry("reviewedBy", "accounts");

		var approved = controller.approve(id, accounts);
		long request = ((Number) approved.get("requestId")).longValue();
		assertThat(approved).containsEntry("requestNo", number).containsEntry("alreadyApproved", false);
		assertThat(requests.get(request)).containsEntry("status", "NEW").containsEntry("requestNo", number);
		assertThat(items(requests.get(request))).extracting(i -> ((Number) i.get("equipmentId")).longValue(),
				i -> i.get("itemStatus"), i -> i.get("ulrNo"))
			.containsExactly(org.assertj.core.groups.Tuple.tuple(first, "PENDING", null),
					org.assertj.core.groups.Tuple.tuple(second, "PENDING", null));
		assertThat(srfs.get(id, viewer)).containsEntry("status", "APPROVED").containsEntry("requestId", request)
			.containsEntry("approvedBy", "accounts").containsEntry("canEdit", false).containsEntry("canUpload", false);

		// A retry makes nothing more and answers with the same request.
		assertThat(controller.approve(id, accounts)).containsEntry("requestId", request)
			.containsEntry("alreadyApproved", true);
		assertThat(count("service_request")).isEqualTo(1);
		assertThat(rows(srfs.get(id, accounts), "history")).extracting(h -> h.get("action"))
			.contains("APPROVE", "REVIEW", "SEND");
		// Approval reserves no ULR.
		assertThat(jdbc.sql("SELECT count(*) FROM service_request_item WHERE ulr_no IS NOT NULL").query(Long.class).single())
			.isZero();
	}

	@Test
	void aWrongReplyIsReturnedWithAReasonACorrectedFormIsSentAgainAndAMistakeCancelled() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		var mail = new SrfMail.Send("a@example.com", "SRF BRS/26/RN/0001", "Please sign");
		controller.send(id, mail, accounts);
		assertThat(inbox.take(reply("a@example.com", "<1@x>"))).isEqualTo(1);
		assertThat(refused(() -> controller.returnForClarification(id, new ReasonBody(" "), accounts)).field())
			.isEqualTo("reason");
		controller.returnForClarification(id, new ReasonBody("Signature missing on page 2"), accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "RETURNED")
			.containsEntry("returnReason", "Signature missing on page 2").containsEntry("canReview", false)
			.containsEntry("canSend", true);
		assertThat(rows(srfs.get(id, accounts), "history"))
			.anySatisfy(h -> assertThat(h).containsEntry("action", "RETURN")
				.containsEntry("reason", "Signature missing on page 2"));
		// The returned mail is not taken a second time; a new reply is awaited and taken.
		assertThat(inbox.take(reply("a@example.com", "<1@x>"))).isZero();
		assertThat(inbox.take(reply("a@example.com", "<2@x>"))).isEqualTo(1);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "RECEIVED");

		int version = (int) srfs.get(id, accounts).get("version");
		SrfForm f = form("a@example.com", "S1", "S2");
		srfs.update(id, new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(),
				f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), version, null), accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "DRAFT").containsEntry("revision", 2);

		assertThatThrownBy(() -> controller.delete(id, accounts)).hasMessageContaining("cancelled");
		controller.cancel(id, accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "CANCELLED").containsEntry("canSend", false);
		assertThatThrownBy(() -> controller.cancel(id, viewer)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> controller.delete(id, viewer)).isInstanceOf(ApiException.class);
		controller.delete(id, accounts);
		assertThatThrownBy(() -> srfs.get(id, accounts)).hasMessageContaining("not found");
	}

	@Test
	void aSignedCopyOfAnEarlierRevisionIsNotApproved() throws Exception {
		Mockito.when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
		long hospital = client("Sushrutha Hospital");
		machine(hospital, "S1", null);
		machine(hospital, "S2", null);
		long id = (long) srfs.create(form(hospital, "a@example.com", "S1"), accounts).get("id");
		String number = (String) srfs.get(id, accounts).get("srfNo");
		var mail = new SrfMail.Send("a@example.com", "SRF " + number, "Please sign");
		controller.send(id, mail, accounts);
		jdbc.sql("UPDATE srf_mailing SET message_id = '<sent@x>'").update();
		// The form is changed and sent again; the client then signs the first mail's form.
		int version = (int) srfs.get(id, accounts).get("version");
		SrfForm f = form(hospital, "a@example.com", "S1", "S2");
		srfs.update(id, new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(),
				f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), version, hospital), accounts);
		controller.send(id, mail, accounts);
		assertThat(inbox.take(reply("a@example.com", "<1@x>", number))).isEqualTo(1);
		assertThat(rows(srfs.get(id, accounts), "replies"))
			.singleElement().satisfies(r -> assertThat(r).containsEntry("revision", 1)
				.containsEntry("current", false));
		assertThat(refused(() -> controller.review(id, accounts)).getMessage()).contains("earlier version");

		// The signed current form, handed over and uploaded by the office.
		controller.upload(id, new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), accounts);
		controller.review(id, accounts);
		assertThat(controller.approve(id, accounts)).containsEntry("requestNo", number);
		assertThat(items(requests.get(((Number) srfs.get(id, accounts).get("requestId")).longValue()))).hasSize(2);
	}

	@Test
	void aReceivedSignedCopyIsApprovedByHandWithoutAReview() {
		long hospital = client("Sushrutha Hospital");
		long machine = machine(hospital, "S1", null);
		long id = (long) srfs.create(form(hospital, "a@example.com", "S1"), accounts).get("id");
		assertThat(refused(() -> controller.approve(id, accounts)).status().value()).isEqualTo(409);
		controller.upload(id, new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), accounts);
		var approved = controller.approve(id, accounts);
		long request = ((Number) approved.get("requestId")).longValue();
		assertThat(items(requests.get(request))).extracting(i -> ((Number) i.get("equipmentId")).longValue())
			.containsExactly(machine);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "APPROVED").containsEntry("approvedBy", "accounts")
			.containsEntry("reviewedBy", "accounts");
		assertThat(controller.approve(id, accounts)).containsEntry("requestId", request)
			.containsEntry("alreadyApproved", true);
		assertThat(count("service_request")).isEqualTo(1);
	}

	@Test
	void theFrequencyMustBeMonthsAndSetsTheNextQaDate() {
		SrfForm f = form("a@example.com", "S1");
		assertThat(refused(() -> srfs.create(withFrequency(f, "soon"), accounts)).field()).isEqualTo("equipment");
		assertThat(refused(() -> srfs.create(withFrequency(f, "61 Months"), accounts)).field()).isEqualTo("equipment");
		long hospital = client("Sushrutha Hospital");
		long machine = machine(hospital, "S1", null);
		long id = (long) srfs.create(withFrequency(form(hospital, "a@example.com", "S1"), "36 Months"), accounts).get("id");
		controller.upload(id, new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), accounts);
		long request = ((Number) controller.approve(id, accounts).get("requestId")).longValue();
		hook.recordQaReport(request, machine, "ULR-1", TODAY, TODAY.minusDays(2), "PASS", accounts);
		assertThat(equipment.get(machine)).containsEntry("qaFrequencyMonths", 36)
			.containsEntry("nextDueDate", TODAY.minusDays(2).plusMonths(36).minusDays(1).toString());
	}

	private static SrfForm withFrequency(SrfForm f, String frequency) {
		return new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(), f.siteAddress(),
				f.emails(), "c", "d", f.equipment().stream().map(e -> new SrfForm.Equipment(e.type(), e.make(), e.model(),
						e.serialNo(), frequency, e.remarks())).toList(),
				f.capability(), 1, f.clientId());
	}

	@Test
	void theOfficeUploadsASignedCopyByHand() {
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		assertThat(refused(() -> controller.upload(id,
				new MockMultipartFile("file", "signed.exe", "application/octet-stream", new byte[] { 1 }), accounts)).field())
			.isEqualTo("file");
		assertThat(refused(() -> controller.upload(id,
				new MockMultipartFile("file", "signed.pdf", "application/pdf", new byte[0]), accounts)).field())
			.isEqualTo("file");
		assertThatThrownBy(() -> controller.upload(id,
				new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), viewer))
			.isInstanceOf(ApiException.class);
		controller.upload(id, new MockMultipartFile("file", "signed.jpg", "image/jpeg", new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 1 }), accounts);
		assertThat(srfs.get(id, accounts)).containsEntry("status", "RECEIVED");
		assertThat(rows(srfs.get(id, accounts), "replies")).singleElement()
			.satisfies(r -> assertThat(r).containsEntry("uploaded", true)
				.containsEntry("current", true).containsEntry("from", "accounts"));
	}

	@Test
	void approvalNeedsTheHospitalItsRegisteredMachinesAndTheApprovePermission() {
		long hospital = client("Sushrutha Hospital");
		machine(hospital, "S1", null);
		long noHospital = signedAndInReview(form("a@example.com", "S1"));
		assertThat(refused(() -> controller.approve(noHospital, accounts)).field()).isEqualTo("clientId");
		long unknown = signedAndInReview(form(hospital, "a@example.com", "S1", "NEW-9"));
		assertThat(refused(() -> controller.approve(unknown, accounts)).getMessage()).contains("NEW-9");
		assertThat(count("service_request")).isZero();

		// Without Approve on Service Request in the role's matrix, the signed copy can't be checked.
		long waiting = (long) srfs.create(form(hospital, "a@example.com", "S1"), accounts).get("id");
		controller.upload(waiting, new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), accounts);
		jdbc.sql("""
				DELETE FROM role_permission WHERE module = 'srf' AND action = 'APPROVE'
				  AND role_id = (SELECT role_id FROM app_user WHERE id = :id)""").param("id", accounts.id()).update();
		try {
			assertThat(srfs.get(waiting, accounts)).containsEntry("canReview", false);
			assertThat(refused(() -> controller.review(waiting, accounts)).status().value()).isEqualTo(403);
			assertThat(refused(() -> controller.returnForClarification(waiting, new ReasonBody("Wrong site"), accounts))
				.status().value()).isEqualTo(403);
			assertThat(refused(() -> controller.review(waiting, viewer)).status().value()).isEqualTo(403);
			controller.review(waiting, admin);
			assertThat(controller.approve(waiting, admin)).containsEntry("alreadyApproved", false);
		}
		finally {
			jdbc.sql("""
					INSERT INTO role_permission (role_id, module, action)
					SELECT role_id, 'srf', 'APPROVE' FROM app_user WHERE id = :id
					ON CONFLICT DO NOTHING""").param("id", accounts.id()).update();
		}
	}

	@SuppressWarnings("unchecked")
	private static List<java.util.Map<String, Object>> rows(java.util.Map<String, Object> srf, String key) {
		return (List<java.util.Map<String, Object>>) srf.get(key);
	}

	private long signedAndInReview(SrfForm form) {
		long id = (long) srfs.create(form, accounts).get("id");
		controller.upload(id, new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF), accounts);
		controller.review(id, accounts);
		return id;
	}

	private static MimeMessage reply(String from, String messageId) throws Exception {
		return reply(from, messageId, "BRS/26/RN/0001");
	}

	private static MimeMessage reply(String from, String messageId, String number) throws Exception {
		var body = new MimeBodyPart();
		body.setText("Signed copy attached");
		var file = new MimeBodyPart();
		file.setDataHandler(new DataHandler(new ByteArrayDataSource(PDF, "application/pdf")));
		file.setFileName("signed.pdf");
		file.setDisposition("attachment");
		var message = new MimeMessage((Session) null) {
			@Override
			protected void updateMessageID() throws MessagingException {
				setHeader("Message-ID", messageId);
			}
		};
		message.setFrom(from);
		message.setSubject("Re: SRF " + number);
		message.setHeader("In-Reply-To", "<sent@x>");
		message.setContent(new MimeMultipart(body, file));
		message.saveChanges();
		return message;
	}

	@BeforeEach
	void noForms() {
		jdbc.sql("DELETE FROM app_setting WHERE key LIKE 'srf_mail_%'").update();
		jdbc.sql("TRUNCATE srf, srf_equipment, srf_capability, srf_mailing RESTART IDENTITY CASCADE").update();
	}

	private static SrfForm form(String emails, String... serials) {
		return form(null, emails, serials);
	}

	private static SrfForm form(Long clientId, String emails, String... serials) {
		return new SrfForm(null, TODAY, "AGFA", "Thane", "Sushrutha Hospital", "Bengaluru", emails, "c", "d",
				List.of(serials).stream()
					.map((s) -> new SrfForm.Equipment("Radiography (Fixed)", "Skanray", "DR 400i", s, "2 Years", ""))
					.toList(),
				CAPABLE, 1, clientId);
	}

	private static final byte[] PDF = "%PDF-1.7 signed".getBytes(StandardCharsets.ISO_8859_1);

	/** Every line confirmed: ticked, or not with the reason. */
	private static final List<SrfForm.Capability> CAPABLE = List.of(
			new SrfForm.Capability("AERB_APPROVAL", true, "TN-101377"), new SrfForm.Capability("QA_DXE", true, null),
			new SrfForm.Capability("NABL_SCOPE", false, "Applied for"), new SrfForm.Capability("COMPETENT_PERSON", true, null),
			new SrfForm.Capability("SUITABLE_EQUIPMENT", true, null), new SrfForm.Capability("ONSITE_TESTING", true, null));

	/** PRD M04: the capability checklist is confirmed on purpose, never by default. */
	@Test
	void anSrfWithOpenCapabilitiesIsNotSentUploadedOrApproved() {
		long hospital = client("Sushrutha Hospital");
		machine(hospital, "S1", null);
		SrfForm f = form(hospital, "a@example.com", "S1");
		SrfForm open = new SrfForm(null, f.srfDate(), f.requesterName(), f.requesterAddress(), f.siteName(), f.siteAddress(),
				f.emails(), "c", "d", f.equipment(), List.of(new SrfForm.Capability("QA_DXE", true, null),
						new SrfForm.Capability("NABL_SCOPE", false, " ")), 1, hospital);
		long id = (long) srfs.create(open, accounts).get("id");
		var copy = new MockMultipartFile("file", "signed.pdf", "application/pdf", PDF);
		assertThatThrownBy(() -> controller.draft(id, accounts)).hasMessageContaining("NABL scope")
			.hasMessageNotContaining("QA-DXE");
		assertThatThrownBy(() -> controller.upload(id, copy, accounts)).hasMessageContaining("Tick these capabilities");

		jdbc.sql("UPDATE srf SET status = 'RECEIVED' WHERE id = :id").param("id", id).update();
		jdbc.sql("""
				INSERT INTO srf_reply_file (srf_id, message_id, from_email, file_name, content_type, content, received_at, revision)
				VALUES (:id, 'm', 'a@example.com', 'signed.pdf', 'application/pdf', :pdf, now(), 1)""")
			.param("id", id).param("pdf", PDF).update();
		assertThatThrownBy(() -> controller.approve(id, accounts)).hasMessageContaining("Tick these capabilities");
		assertThat(count("service_request")).isZero();
	}

	@Test
	void aFileThatIsNotWhatItsNameSaysIsRefused() {
		long id = (long) srfs.create(form("a@example.com", "S1"), accounts).get("id");
		for (String name : List.of("fake.pdf", "fake.docx", "fake.png", "fake.jpg")) {
			assertThatThrownBy(() -> controller.upload(id, new MockMultipartFile("file", name, "application/pdf",
					"MZ not a document".getBytes(StandardCharsets.ISO_8859_1)), accounts)).hasMessageContaining("not a real PDF");
		}
		assertThat(srfs.get(id, accounts)).containsEntry("status", "DRAFT");
	}

	@Test
	void theSrfDateIsADayOfTheCurrentMonthUpToToday() {
		SrfForm f = form("a@example.com", "S1");
		java.util.function.Function<LocalDate, SrfForm> on = (date) -> new SrfForm(null, date, f.requesterName(),
				f.requesterAddress(), f.siteName(), f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), 1, null);
		LocalDate now = TODAY;
		assertThat(refused(() -> srfs.create(on.apply(LocalDate.of(1999, 9, 9)), accounts)).field()).isEqualTo("srfDate");
		assertThat(refused(() -> srfs.create(on.apply(now.withDayOfMonth(1).minusDays(1)), accounts)).field()).isEqualTo("srfDate");
		assertThat(refused(() -> srfs.create(on.apply(now.plusDays(1)), accounts)).field()).isEqualTo("srfDate");
		srfs.create(on.apply(now.withDayOfMonth(1)), accounts);
		long id = (long) srfs.create(on.apply(now), accounts).get("id");
		// An SRF saved long ago keeps its date when it is edited, but cannot be moved to another old date.
		jdbc.sql("UPDATE srf SET srf_date = :d WHERE id = :id").param("d", now.minusDays(90)).param("id", id).update();
		srfs.update(id, new SrfForm(null, now.minusDays(90), f.requesterName(), f.requesterAddress(), f.siteName(),
				f.siteAddress(), f.emails(), "c", "d", f.equipment(), f.capability(), 1, null), accounts);
		assertThat(refused(() -> srfs.update(id, on.apply(now.minusDays(89)), accounts)).field()).isEqualTo("srfDate");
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
				"SUSHRUTHA HOSPITAL", "TN-101377");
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
