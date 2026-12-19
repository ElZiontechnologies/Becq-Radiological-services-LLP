package com.becq.qamanager.crm.client;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ReasonBody;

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
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/clients")
public class ClientController {

	private final ClientService clients;
	private final ClientTimelineService timelines;
	private final ClientImportService imports;
	private final ClientCategories categories;
	private final ClientMatcher matcher;
	private final com.becq.qamanager.crm.approval.ImportApprovals importApprovals;

	public ClientController(ClientService clients, ClientTimelineService timelines, ClientImportService imports,
			ClientCategories categories, ClientMatcher matcher, com.becq.qamanager.crm.approval.ImportApprovals importApprovals) {
		this.matcher = matcher;
		this.importApprovals = importApprovals;
		this.clients = clients;
		this.timelines = timelines;
		this.imports = imports;
		this.categories = categories;
	}

	/** The category a name suggests; empty when no word fits. */
	@GetMapping("/categories/suggest")
	public Map<String, Object> suggestCategory(@RequestParam(required = false) String name) {
		ClientCategories.Suggestion s = categories.suggest(name);
		if (s == null) {
			return Map.of();
		}
		Map<String, Object> out = new java.util.LinkedHashMap<>();
		out.put("category", s.category());
		out.put("folderCode", s.folderCode());
		out.put("folderName", s.folderName());
		out.put("word", s.word());
		return out;
	}

	/** Registered clients a new entry may be, with why; empty when none. The form asks the user before saving. */
	@GetMapping("/matches")
	public List<Map<String, Object>> matches(@RequestParam(required = false) String name, @RequestParam(required = false) String city,
			@RequestParam(required = false) String district, @RequestParam(required = false) String pin,
			@RequestParam(required = false) String gstin, @RequestParam(required = false) String elora,
			@RequestParam(defaultValue = "0") long except) {
		return matcher.find(new ClientMatcher.Entry(name, city, district, pin, gstin, elora), except);
	}

	@GetMapping("/categories")
	public List<Map<String, Object>> categories() {
		return categories.list();
	}

	record CategoryBody(String folderCode, List<String> words) {
	}

	@PutMapping("/categories/{id}")
	public void updateCategory(@PathVariable long id, @RequestBody CategoryBody body, @AuthenticationPrincipal SessionUser user) {
		categories.update(id, body.folderCode(), body.words(), user);
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) String q, @RequestParam(required = false) String type,
			@RequestParam(required = false) String city, @RequestParam(required = false) Boolean active,
			@RequestParam(required = false) String health, @RequestParam(defaultValue = "1") int page) {
		return clients.list(q, type, city, active, health, page);
	}

	@GetMapping("/folders")
	public java.util.List<java.util.Map<String, Object>> folders(@AuthenticationPrincipal SessionUser user) {
		return clients.folders(user);
	}

	/** The office's own columns, added while importing a sheet. */
	@GetMapping("/columns")
	public List<String> columns() {
		return clients.columns();
	}

	@PostMapping("/folders")
	public java.util.Map<String, Object> addFolder(@RequestBody java.util.Map<String, String> folder,
			@AuthenticationPrincipal SessionUser user) {
		return clients.addFolder(folder.get("name"), user);
	}

	@GetMapping("/{id}")
	public Map<String, Object> get(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return clients.get(id, user);
	}

	@PostMapping
	public Map<String, Object> create(@RequestBody ClientForm form, @AuthenticationPrincipal SessionUser user) {
		return clients.create(form, user);
	}

	@PutMapping("/{id}")
	public Map<String, Object> update(@PathVariable long id, @RequestBody ClientForm form,
			@AuthenticationPrincipal SessionUser user) {
		return clients.update(id, form, user);
	}

	@PostMapping("/{id}/deactivate")
	public Map<String, Object> deactivate(@PathVariable long id, @RequestBody ReasonBody body,
			@AuthenticationPrincipal SessionUser user) {
		return clients.deactivate(id, body.reason(), user);
	}

	/** {"confirm": the client's exact name}. Refused for a client with machines or requests. */
	@PostMapping("/{id}/delete")
	public Map<String, Object> delete(@PathVariable long id, @RequestBody Confirm body, @AuthenticationPrincipal SessionUser user) {
		return clients.delete(id, body.confirm(), user);
	}

	record Confirm(String confirm) {
	}

	/** Checks only, unless the caller says dryRun: false. */
	@PostMapping("/import")
	public Map<String, Object> importRows(@RequestBody Import body, @AuthenticationPrincipal SessionUser user) {
		boolean sheetType = Boolean.TRUE.equals(body.sheetType());
		if (!Boolean.FALSE.equals(body.dryRun())) {
			return imports.importRows(body.rows(), true, body.folder(), sheetType, user);
		}
		// Import: every ready row waits in the approval inbox; an administrator's approval saves it.
		return importApprovals.queue(body.rows(), body.folder(), sheetType, body.source(), user);
	}

	/** folder: the folder the import was opened in, if any; sheetType: each row's Type column chooses its folder instead. */
	/** source: the file's name, shown on the approval cards. */
	record Import(List<Map<String, String>> rows, Boolean dryRun, String folder, Boolean sheetType, String source) {
	}

	@PostMapping("/{id}/reactivate")
	public Map<String, Object> reactivate(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		return clients.reactivate(id, user);
	}

	@GetMapping("/similar")
	public Map<String, Object> similar(@RequestParam(defaultValue = "") String name) {
		return Map.of("items", clients.similar(name));
	}

	@GetMapping("/{id}/timeline")
	public Map<String, Object> timeline(@PathVariable long id) {
		return timelines.timeline(id);
	}

	@PostMapping("/{id}/activities")
	public Map<String, Object> addActivity(@PathVariable long id, @RequestBody ActivityForm form,
			@AuthenticationPrincipal SessionUser user) {
		return Map.of("id", timelines.addActivity(id, form, user));
	}

	@PostMapping("/{id}/activities/{activityId}/done")
	public Map<String, Object> activityDone(@PathVariable long id, @PathVariable long activityId,
			@AuthenticationPrincipal SessionUser user) {
		timelines.markDone(id, activityId, user);
		return Map.of("done", true);
	}

	@GetMapping("/export.csv")
	public ResponseEntity<byte[]> export(@RequestParam(required = false) String q,
			@RequestParam(required = false) String type, @RequestParam(required = false) String city,
			@RequestParam(required = false) Boolean active, @RequestParam(required = false) String health,
			@AuthenticationPrincipal SessionUser user) {
		String csv = clients.exportCsv(q, type, city, active, health, user);
		return ResponseEntity.ok()
			.contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
			.header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"becq-clients.csv\"")
			.body(csv.getBytes(StandardCharsets.UTF_8));
	}
}
