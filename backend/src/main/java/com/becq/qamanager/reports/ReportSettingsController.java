package com.becq.qamanager.reports;

import java.time.Duration;
import java.util.Arrays;

import jakarta.validation.Valid;

import com.becq.qamanager.auth.SessionUser;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Report settings (read by everyone, changed by administrators) and the images printed on reports. */
@RestController
@RequestMapping("/api/reports")
public class ReportSettingsController {

	private static final int MAX_IMAGE_BYTES = 600 * 1024;
	private static final byte[] PNG_SIGNATURE = { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n' };
	private static final byte[] JPEG_SIGNATURE = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF };

	private final ReportSettingsRepository settings;

	public ReportSettingsController(ReportSettingsRepository settings) {
		this.settings = settings;
	}

	@GetMapping("/settings")
	public ReportSettings get() {
		return settings.get();
	}

	@PutMapping("/settings")
	@Transactional
	public ReportSettings update(@AuthenticationPrincipal SessionUser user, @Valid @RequestBody ReportSettings body) {
		requireAdmin(user);
		// Locked while checked and saved, so no report takes a ULR in between.
		settings.getForUpdate();
		if (!ReportSettingsRepository.fits(body.ulrNext(), body.ulrDigits())) {
			throw new ReportExceptions.BadRequest("The next ULR number has more digits than set");
		}
		settings.highestUlrNumber(body.ulrPrefix(), body.ulrDigits())
			.filter(used -> body.ulrNext() <= used)
			.ifPresent(used -> {
				throw new ReportExceptions.BadRequest("ULR " + ReportSettingsRepository.ulr(body.ulrPrefix(), used,
						body.ulrDigits()) + " is already used. The next ULR must be " + (used + 1) + " or higher");
			});
		settings.update(body);
		return settings.get();
	}

	/** Replaces an image. The body is the PNG or JPEG file itself. */
	@PutMapping(path = "/settings/images/{kind}", consumes = { MediaType.IMAGE_PNG_VALUE, MediaType.IMAGE_JPEG_VALUE })
	public ReportSettings uploadImage(@AuthenticationPrincipal SessionUser user, @PathVariable ReportSettings.Image kind,
			@RequestHeader("Content-Type") MediaType contentType, @RequestBody byte[] data) {
		requireAdmin(user);
		if (data.length > MAX_IMAGE_BYTES) {
			throw new ReportExceptions.BadRequest("The image must be smaller than 600 KB");
		}
		String type = contentType.getType() + "/" + contentType.getSubtype();
		byte[] signature = MediaType.IMAGE_PNG_VALUE.equals(type) ? PNG_SIGNATURE : JPEG_SIGNATURE;
		if (data.length < signature.length || !Arrays.equals(data, 0, signature.length, signature, 0, signature.length)) {
			throw new ReportExceptions.BadRequest("The file is not a PNG or JPEG image");
		}
		settings.replaceImage(kind, type, data, user.id());
		return settings.get();
	}

	@DeleteMapping("/settings/images/{kind}")
	public ReportSettings removeImage(@AuthenticationPrincipal SessionUser user, @PathVariable ReportSettings.Image kind) {
		requireAdmin(user);
		settings.removeImage(kind);
		return settings.get();
	}

	/** Images never change once stored, so the browser may cache them. */
	@GetMapping("/images/{id}")
	public ResponseEntity<byte[]> image(@PathVariable long id) {
		return settings.image(id)
			.map(image -> ResponseEntity.ok()
				.contentType(MediaType.parseMediaType(image.contentType()))
				.cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
				.body(image.data()))
			.orElseThrow(ReportExceptions.NotFound::new);
	}

	private static void requireAdmin(SessionUser user) {
		if (!ReportAccess.canManageSettings(user)) {
			throw new ReportExceptions.Forbidden("Only an administrator can change report settings");
		}
	}
}
