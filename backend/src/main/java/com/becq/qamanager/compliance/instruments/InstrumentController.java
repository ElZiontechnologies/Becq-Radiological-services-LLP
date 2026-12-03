package com.becq.qamanager.compliance.instruments;

import java.util.List;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CalibrationForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CheckForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Detail;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Instrument;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;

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
@RequestMapping("/api/compliance/instruments")
public class InstrumentController {

	private final InstrumentService service;

	public InstrumentController(InstrumentService service) {
		this.service = service;
	}

	@GetMapping
	public List<Instrument> list(@RequestParam(defaultValue = "false") boolean all,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.list(all);
	}

	@GetMapping("/{id}")
	public Detail detail(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return service.detail(id);
	}

	@PostMapping(consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Instrument create(@ModelAttribute InstrumentForm form, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.create(form, user);
	}

	@PutMapping(path = "/{id}", consumes = "multipart/form-data")
	public Instrument update(@PathVariable long id, @ModelAttribute InstrumentForm form,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.update(id, form, user);
	}

	@PostMapping("/{id}/deactivate")
	public Instrument deactivate(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(id, false, user);
	}

	@PostMapping("/{id}/reactivate")
	public Instrument reactivate(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.setActive(id, true, user);
	}

	@PostMapping(path = "/{id}/calibrations", consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Detail addCalibration(@PathVariable long id, @ModelAttribute CalibrationForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.addCalibration(id, form, file, user);
	}

	@PostMapping("/{id}/calibrations/{calibrationId}/deactivate")
	public Detail removeCalibration(@PathVariable long id, @PathVariable long calibrationId,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.removeCalibration(id, calibrationId, user);
	}

	@PostMapping(path = "/{id}/checks", consumes = "multipart/form-data")
	@ResponseStatus(HttpStatus.CREATED)
	public Detail addCheck(@PathVariable long id, @ModelAttribute CheckForm form,
			@RequestPart(name = "file", required = false) MultipartFile file,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.EDIT);
		return service.addCheck(id, form, file, user);
	}
}
