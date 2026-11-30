package com.becq.qamanager.compliance.aerb;

import java.util.List;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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

	public AuthorisationController(AuthorisationService service) {
		this.service = service;
	}

	@GetMapping
	public List<Authorisation> list(@RequestParam(defaultValue = "false") boolean all,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(all);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Authorisation create(@ModelAttribute AuthorisationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(form, file, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Authorisation update(@PathVariable long id, @ModelAttribute AuthorisationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(id, form, file, user);
	}

	@PostMapping("/{id}/deactivate")
	public Authorisation deactivate(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(id, false, user);
	}

	@PostMapping("/{id}/reactivate")
	public Authorisation reactivate(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(id, true, user);
	}
}
