package com.becq.qamanager.compliance.files;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** Downloads for any signed-in user. Uploads happen inside each feature's own save endpoint. */
@RestController
public class FileController {

	private final FileStorageService files;

	public FileController(FileStorageService files) {
		this.files = files;
	}

	@GetMapping("/api/files/{id}")
	public ResponseEntity<InputStreamResource> download(@PathVariable long id) {
		return files.find(id)
			.map(file -> {
				InputStream body = files.open(file);
				return ResponseEntity.ok()
					.contentType(MediaType.parseMediaType(file.contentType()))
					.contentLength(file.sizeBytes())
					.header(HttpHeaders.CONTENT_DISPOSITION,
							ContentDisposition.attachment().filename(file.originalName(), StandardCharsets.UTF_8)
								.build().toString())
					.header("X-Content-Type-Options", "nosniff")
					.header(HttpHeaders.CACHE_CONTROL, "private, no-store")
					.body(new InputStreamResource(body));
			})
			.orElseGet(() -> ResponseEntity.notFound().build());
	}

}
