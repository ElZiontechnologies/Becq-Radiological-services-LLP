package com.becq.qamanager.crm.client;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ReasonBody;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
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
	private final ClientImageService images;

	public ClientController(ClientService clients, ClientTimelineService timelines, ClientImageService images) {
		this.clients = clients;
		this.timelines = timelines;
		this.images = images;
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(required = false) String q, @RequestParam(required = false) String type,
			@RequestParam(required = false) String city, @RequestParam(required = false) Boolean active,
			@RequestParam(required = false) String health, @RequestParam(defaultValue = "1") int page) {
		return clients.list(q, type, city, active, health, page);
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

	/** The hospital's photo. The page asks with ?v=<updated time>, so a changed photo is a new address and caching is safe. */
	@GetMapping("/{id}/image")
	public ResponseEntity<byte[]> image(@PathVariable long id) {
		return images.image(id)
			.map(image -> ResponseEntity.ok()
				.contentType(MediaType.parseMediaType(image.contentType()))
				.cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePrivate())
				.body(image.bytes()))
			// An <img> asks for an image, so a JSON error could not be sent; a bare 404 is.
			.orElseGet(() -> ResponseEntity.notFound().build());
	}

	/** The photo's bytes as the body. At most one byte past the limit is read, so a huge upload is refused cheaply. */
	@PutMapping("/{id}/image")
	public Map<String, Object> saveImage(@PathVariable long id, HttpServletRequest request,
			@AuthenticationPrincipal SessionUser user) throws IOException {
		images.save(id, request.getInputStream().readNBytes(ClientImageService.MAX_BYTES + 1), user);
		return Map.of("id", id);
	}

	@DeleteMapping("/{id}/image")
	public Map<String, Object> removeImage(@PathVariable long id, @AuthenticationPrincipal SessionUser user) {
		images.remove(id, user);
		return Map.of("id", id);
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
