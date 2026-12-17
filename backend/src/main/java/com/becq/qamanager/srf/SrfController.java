package com.becq.qamanager.srf;

import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.ReasonBody;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/srf")
public class SrfController {

	private final SrfService srfs;

	private final SrfMail mail;

	private final SrfInbox inbox;

	private final WordPdf wordPdf;

	private final SrfApproval approval;

	public SrfController(SrfService srfs, SrfMail mail, SrfInbox inbox, WordPdf wordPdf, SrfApproval approval) {
		this.approval = approval;
		this.srfs = srfs;
		this.mail = mail;
		this.inbox = inbox;
		this.wordPdf = wordPdf;
	}

	@PostMapping("/check-replies")
	public Map<String, Object> checkReplies(@AuthenticationPrincipal SessionUser user) {
		return inbox.checkNow(user);
	}

	@GetMapping("/{id}/replies/{fileId}")
	public ResponseEntity<byte[]> reply(@PathVariable long id, @PathVariable long fileId,
			@AuthenticationPrincipal SessionUser user) {
		SrfInbox.ReplyFile file = inbox.file(id, fileId, user);
		// Word downloads; a PDF or photo can be looked at in the browser.
		var disposition = SrfWord.TYPE.equals(file.type()) ? ContentDisposition.attachment()
				: ContentDisposition.inline();
		return ResponseEntity.ok()
			.contentType(MediaType.parseMediaType(file.type()))
			.header(HttpHeaders.CONTENT_DISPOSITION,
					disposition.filename(file.name(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
			.body(file.content());
	}

	/** A received Word file as a PDF, to be read in the app. The download stays the client's own file. */
	@GetMapping(value = "/{id}/replies/{fileId}/pdf", produces = MediaType.APPLICATION_PDF_VALUE)
	public byte[] replyAsPdf(@PathVariable long id, @PathVariable long fileId,
			@AuthenticationPrincipal SessionUser user) {
		SrfInbox.ReplyFile file = inbox.file(id, fileId, user);
		if (!SrfWord.TYPE.equals(file.type())) {
			throw ApiException.notFound("File not found");
		}
		return wordPdf.convert(file.content());
	}

	/** The signed copy, uploaded by the office when it did not come in through the inbox check. */
	@PostMapping(value = "/{id}/signed-copy", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public Map<String, Object> upload(@PathVariable long id, @RequestPart("file") MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		return approval.upload(id, file, user);
	}

	@PostMapping("/{id}/review")
	public Map<String, Object> review(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return approval.review(id, user);
	}

	/** Approving creates the pending work; a retry answers with the same request. */
	@PostMapping("/{id}/approve")
	public Map<String, Object> approve(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return approval.approve(id, user);
	}

	@PostMapping("/{id}/return")
	public Map<String, Object> returnForClarification(@PathVariable long id, @RequestBody(required = false) ReasonBody body,
			@AuthenticationPrincipal SessionUser user) {
		return approval.returnForClarification(id, body == null ? null : body.reason(), user);
	}

	@PostMapping("/{id}/cancel")
	public Map<String, Object> cancel(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return srfs.cancel(id, user);
	}

	@PostMapping("/{id}/delete")
	public Map<String, Object> delete(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return srfs.delete(id, user);
	}

	@GetMapping("/{id}/email")
	public Map<String, Object> draft(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return mail.draft(id, user);
	}

	@PostMapping("/{id}/send")
	public Map<String, Object> send(@PathVariable long id, @RequestBody SrfMail.Send form,
			@AuthenticationPrincipal SessionUser user) {
		return mail.send(id, form, user);
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) String q,
			@RequestParam(required = false) String status, @RequestParam(defaultValue = "1") int page,
			@AuthenticationPrincipal SessionUser user) {
		return srfs.list(q, status, page, user);
	}

	/** What a new form starts with: the next number and the wording used last. */
	@GetMapping("/defaults")
	public Map<String, Object> defaults(@AuthenticationPrincipal SessionUser user) {
		return srfs.defaults(user);
	}

	/** The SRF number a hospital has, or the one it will be given when the SRF is saved. */
	@GetMapping("/number")
	public Map<String, Object> number(@RequestParam long clientId, @AuthenticationPrincipal SessionUser user) {
		return srfs.numberFor(clientId, user);
	}

	@GetMapping("/{id}")
	public Map<String, Object> get(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return srfs.get(id, user);
	}

	// The preview is the Word form that is mailed, shown as PDF, so the two cannot differ.
	@GetMapping(value = "/{id}/pdf", produces = MediaType.APPLICATION_PDF_VALUE)
	public ResponseEntity<byte[]> pdf(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		Map<String, Object> srf = srfs.get(id, user);
		String name = srf.get("srfNo").toString().replaceAll("[^A-Za-z0-9-]", "-") + ".pdf";
		return ResponseEntity.ok()
			.header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline().filename(name).build().toString())
			.body(wordPdf.convert(SrfWord.write(srf)));
	}

	@GetMapping(value = "/{id}/word", produces = SrfWord.TYPE)
	public ResponseEntity<byte[]> word(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		Map<String, Object> srf = srfs.get(id, user);
		String name = srf.get("srfNo").toString().replaceAll("[^A-Za-z0-9-]", "-") + ".docx";
		return ResponseEntity.ok()
			.header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
			.body(SrfWord.write(srf));
	}

	@PostMapping
	public Map<String, Object> create(@RequestBody SrfForm form, @AuthenticationPrincipal SessionUser user) {
		return srfs.create(form, user);
	}

	@PutMapping("/{id}")
	public Map<String, Object> update(@PathVariable long id, @RequestBody SrfForm form,
			@AuthenticationPrincipal SessionUser user) {
		return srfs.update(id, form, user);
	}
}
