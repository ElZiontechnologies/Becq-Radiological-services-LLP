package com.becq.qamanager.crm.equipment;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/equipment")
public class EquipmentController {

	record Decommission(String reason, LocalDate date) {
	}

	record Import(List<Map<String, String>> rows, Boolean dryRun) {
	}

	private final EquipmentService equipment;
	private final EquipmentImportService imports;

	public EquipmentController(EquipmentService equipment, EquipmentImportService imports) {
		this.equipment = equipment;
		this.imports = imports;
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) Long clientId,
			@RequestParam(required = false) String folder,
			@RequestParam(required = false) String modality, @RequestParam(required = false) String status,
			@RequestParam(required = false) String q, @RequestParam(required = false) Integer page) {
		return equipment.list(clientId, folder, modality, status, q, page);
	}

	@GetMapping("/cards")
	public Map<String, Object> cards(@RequestParam(required = false) String folder,
			@RequestParam(required = false) String modality,
			@RequestParam(required = false) String status, @RequestParam(required = false) String q,
			@RequestParam(required = false) Integer page) {
		return equipment.cards(folder, modality, status, q, page);
	}

	@GetMapping("/due")
	public Map<String, Object> due(@RequestParam(required = false) String bucket,
			@RequestParam(required = false) String modality, @RequestParam(required = false) String month,
			@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate day,
			@RequestParam(required = false) Integer page) {
		return equipment.due(bucket, modality, month, day, page);
	}

	@GetMapping("/due-days")
	public Map<String, Object> dueDays(@RequestParam(required = false) String modality) {
		return equipment.dueByDay(modality);
	}

	@GetMapping("/due-months")
	public Map<String, Object> dueMonths(@RequestParam(required = false) String modality) {
		return equipment.dueMonths(modality);
	}

	@GetMapping("/bundles")
	public Map<String, Object> bundles(@RequestParam(defaultValue = "30") int days,
			@RequestParam(required = false) Long clientId) {
		return Map.of("items", equipment.bundles(days, clientId));
	}

	@GetMapping("/{id}")
	public Map<String, Object> get(@PathVariable long id) {
		return equipment.get(id);
	}

	@GetMapping("/{id}/history")
	public Map<String, Object> history(@PathVariable long id) {
		return equipment.history(id);
	}

	@PostMapping
	public Map<String, Object> create(@RequestBody EquipmentForm form, @AuthenticationPrincipal SessionUser user) {
		return Map.of("id", equipment.create(form, user));
	}

	@PutMapping("/{id}")
	public Map<String, Object> update(@PathVariable long id, @RequestBody EquipmentForm form,
			@AuthenticationPrincipal SessionUser user) {
		equipment.update(id, form, user);
		return Map.of("id", id);
	}

	@PostMapping("/{id}/decommission")
	public Map<String, Object> decommission(@PathVariable long id, @RequestBody Decommission body,
			@AuthenticationPrincipal SessionUser user) {
		equipment.decommission(id, body.reason(), body.date(), user);
		return Map.of("id", id);
	}

	@PostMapping("/{id}/recommission")
	public Map<String, Object> recommission(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		equipment.recommission(id, user);
		return Map.of("id", id);
	}

	/** {"confirm": the exact serial number}. Refused for a machine with requests or history. */
	@PostMapping("/{id}/delete")
	public Map<String, Object> delete(@PathVariable long id, @RequestBody Confirm body, @AuthenticationPrincipal SessionUser user) {
		return equipment.delete(id, body.confirm(), user);
	}

	record Confirm(String confirm) {
	}

	/** Checks only, unless the caller says dryRun: false. */
	@PostMapping("/import")
	public Map<String, Object> importRows(@RequestBody Import body, @AuthenticationPrincipal SessionUser user) {
		return imports.importRows(body.rows(), !Boolean.FALSE.equals(body.dryRun()), user);
	}
}
