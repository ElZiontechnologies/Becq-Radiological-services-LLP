package com.becq.qamanager.compliance.instruments;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;
import com.becq.qamanager.compliance.common.Paged;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Instrument;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/compliance/instruments")
public class InstrumentController {

	private final InstrumentService service;

	public InstrumentController(InstrumentService service) {
		this.service = service;
	}

	@GetMapping
	public Paged<Instrument> list(@RequestParam(defaultValue = "1") int page,
			@RequestParam(name = "q", required = false) String search, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(page, search);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Instrument create(@ModelAttribute InstrumentForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(form, file, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Instrument update(@PathVariable long id, @ModelAttribute InstrumentForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(id, form, file, user);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		service.delete(id, user);
	}

	@PutMapping(path = "/{id}/file", consumes = "multipart/form-data")
	public Instrument attachFile(@PathVariable long id, @RequestPart("file") MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.attachFile(id, file, user);
	}

	@DeleteMapping("/{id}/file")
	public Instrument removeFile(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.removeFile(id, user);
	}
}
