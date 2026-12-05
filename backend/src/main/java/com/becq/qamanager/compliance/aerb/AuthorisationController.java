package com.becq.qamanager.compliance.aerb;

import java.util.Locale;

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
/** The same endpoints serve the AERB and the SRF certificates; the section in the path says which. */
@RequestMapping("/api/compliance/{section:aerb|srf}/authorisations")
public class AuthorisationController {

	private final AuthorisationService service;

	public AuthorisationController(AuthorisationService service) {
		this.service = service;
	}

	private static String kind(String section) {
		return section.toUpperCase(Locale.ROOT);
	}

	@GetMapping
	public Paged<Authorisation> list(@PathVariable String section, @RequestParam(defaultValue = "1") int page,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(kind(section), page);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Authorisation create(@PathVariable String section, @ModelAttribute AuthorisationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(kind(section), form, file, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Authorisation update(@PathVariable String section, @PathVariable long id, @ModelAttribute AuthorisationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(kind(section), id, form, file, user);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable String section, @PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		service.delete(kind(section), id, user);
	}

	@PutMapping(path = "/{id}/file", consumes = "multipart/form-data")
	public Authorisation attachFile(@PathVariable String section, @PathVariable long id, @RequestPart("file") MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.attachFile(kind(section), id, file, user);
	}

	@DeleteMapping("/{id}/file")
	public Authorisation removeFile(@PathVariable String section, @PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.removeFile(kind(section), id, user);
	}
}
