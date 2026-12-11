package com.becq.qamanager.compliance.aerb;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;
import com.becq.qamanager.compliance.common.Paged;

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
@RequestMapping("/api/compliance/aerb/authorisations")
public class AuthorisationController {

	private final AuthorisationService service;
	private final AuthorisationPicker picker;

	public AuthorisationController(AuthorisationService service, AuthorisationPicker picker) {
		this.service = service;
		this.picker = picker;
	}

	/** The hospitals the add form offers. */
	@GetMapping("/picker/clients")
	public java.util.List<java.util.Map<String, Object>> pickClients(@RequestParam(name = "q", required = false) String search,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return picker.clients(search);
	}

	/** One hospital's machines with their SRF number and open ULRs. */
	@GetMapping("/picker/clients/{id}/machines")
	public java.util.Map<String, Object> pickMachines(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return picker.machines(id);
	}

	@GetMapping
	public Paged<Authorisation> list(@RequestParam(defaultValue = "1") int page,
			@RequestParam(name = "q", required = false) String search, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(page, search);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Authorisation create(@ModelAttribute AuthorisationForm form, @ModelAttribute AuthorisationLink link,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@RequestPart(name = "srfFile", required = false) MultipartFile srfFile,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(form, link, file, srfFile, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Authorisation update(@PathVariable long id, @ModelAttribute AuthorisationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@RequestPart(name = "srfFile", required = false) MultipartFile srfFile,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(id, form, file, srfFile, user);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		service.delete(id, user);
	}

	@PutMapping(path = "/{id}/file", consumes = "multipart/form-data")
	public Authorisation attachFile(@PathVariable long id, @RequestPart("file") MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.attachFile(id, AuthorisationService.Slot.AERB, file, user);
	}

	@DeleteMapping("/{id}/file")
	public Authorisation removeFile(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.removeFile(id, AuthorisationService.Slot.AERB, user);
	}

	@PutMapping(path = "/{id}/srf-file", consumes = "multipart/form-data")
	public Authorisation attachSrfFile(@PathVariable long id, @RequestPart("file") MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.attachFile(id, AuthorisationService.Slot.SRF, file, user);
	}

	@DeleteMapping("/{id}/srf-file")
	public Authorisation removeSrfFile(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.removeFile(id, AuthorisationService.Slot.SRF, user);
	}
}
