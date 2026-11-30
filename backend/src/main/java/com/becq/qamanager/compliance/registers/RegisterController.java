package com.becq.qamanager.compliance.registers;

import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** /api/compliance/registers/{key}: scope, signatories, pt-ilc, uncertainty, audits, nonconformities, documents. */
@RestController
@RequestMapping("/api/compliance/registers/{key}")
public class RegisterController {

	private final RegisterService service;

	public RegisterController(RegisterService service) {
		this.service = service;
	}

	@GetMapping
	public List<Map<String, Object>> list(@PathVariable String key, @RequestParam(defaultValue = "false") boolean all,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(key, all);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Map<String, Object> create(@PathVariable String key, @RequestParam Map<String, String> params,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(key, params, file, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Map<String, Object> update(@PathVariable String key, @PathVariable long id,
			@RequestParam Map<String, String> params, @RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(key, id, params, file, user);
	}

	@PostMapping("/{id}/deactivate")
	public Map<String, Object> deactivate(@PathVariable String key, @PathVariable long id,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(key, id, false, user);
	}

	@PostMapping("/{id}/reactivate")
	public Map<String, Object> reactivate(@PathVariable String key, @PathVariable long id,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(key, id, true, user);
	}
}
