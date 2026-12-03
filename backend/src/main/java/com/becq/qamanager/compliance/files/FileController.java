package com.becq.qamanager.compliance.files;

import java.nio.charset.StandardCharsets;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAccess;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Downloads for users who may read Compliance. ?inline=true shows the file in the browser instead. Uploads happen inside each feature's own save endpoint. */
@RestController
public class FileController {

	private final FileStorageService files;

	public FileController(FileStorageService files) {
		this.files = files;
	}

	@GetMapping("/api/files/{id}")
	public ResponseEntity<byte[]> download(@PathVariable long id, @RequestParam(defaultValue = "false") boolean inline,
			@AuthenticationPrincipal SessionUser user) {
		ComplianceAccess.require(user, ComplianceAccess.READ);
		return files.find(id)
			.flatMap(file -> files.content(id).map(bytes -> ResponseEntity.ok()
				.contentType(MediaType.parseMediaType(file.contentType()))
				.contentLength(bytes.length)
				.header(HttpHeaders.CONTENT_DISPOSITION,
						(inline ? ContentDisposition.inline() : ContentDisposition.attachment()).filename(file.originalName(), StandardCharsets.UTF_8).build().toString())
				.header("X-Content-Type-Options", "nosniff")
				.header(HttpHeaders.CACHE_CONTROL, "private, no-store")
				.body(bytes)))
			.orElseGet(() -> ResponseEntity.notFound().build());
	}
}
