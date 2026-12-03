package com.becq.qamanager.crm.client;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.CrmAudit;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A hospital's photo for its Equipment Register card. Only JPEG, PNG and WebP, checked by their first bytes. */
@Service
public class ClientImageService {

	/** Below the 1 MB the production proxy accepts; the browser sends a shrunk JPEG of about 100–200 KB. */
	static final int MAX_BYTES = 900_000;

	public record Image(String contentType, byte[] bytes, OffsetDateTime updatedAt) {
	}

	private final JdbcClient jdbc;
	private final CrmAudit audit;

	public ClientImageService(JdbcClient jdbc, CrmAudit audit) {
		this.jdbc = jdbc;
		this.audit = audit;
	}

	public Optional<Image> image(long clientId) {
		return jdbc.sql("SELECT content_type, bytes, updated_at FROM client_image WHERE client_id = :id")
			.param("id", clientId)
			.query((rs, n) -> new Image(rs.getString(1), rs.getBytes(2), rs.getObject(3, OffsetDateTime.class)))
			.optional();
	}

	@Transactional
	public void save(long clientId, byte[] bytes, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		requireActiveClient(clientId);
		if (bytes == null || bytes.length == 0) {
			throw ApiException.invalid("image", "Choose a photo");
		}
		if (bytes.length > MAX_BYTES) {
			throw ApiException.invalid("image", "The photo is too large. Use one under 900 KB");
		}
		String type = typeOf(bytes);
		if (type == null) {
			throw ApiException.invalid("image", "Use a JPEG, PNG or WebP photo");
		}
		jdbc.sql("""
				INSERT INTO client_image (client_id, content_type, bytes, updated_by, updated_at)
				VALUES (:id, :type, :bytes, :userId, now())
				ON CONFLICT (client_id) DO UPDATE
				SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes,
				    updated_by = EXCLUDED.updated_by, updated_at = now()""")
			.param("id", clientId)
			.param("type", type)
			.param("bytes", bytes)
			.param("userId", user.id())
			.update();
		audit.record(user, "IMAGE", CrmAudit.CLIENT, clientId, Map.of("bytes", bytes.length));
	}

	@Transactional
	public void remove(long clientId, SessionUser user) {
		Access.require(user, Access.CLIENT_EDIT);
		requireActiveClient(clientId);
		if (jdbc.sql("DELETE FROM client_image WHERE client_id = :id").param("id", clientId).update() > 0) {
			audit.record(user, "IMAGE_REMOVED", CrmAudit.CLIENT, clientId, Map.of());
		}
	}

	private void requireActiveClient(long clientId) {
		boolean active = jdbc.sql("SELECT active FROM client WHERE id = :id FOR UPDATE")
			.param("id", clientId)
			.query(Boolean.class)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Client not found"));
		if (!active) {
			throw ApiException.invalid("image", "This client is inactive. Reactivate it first");
		}
	}

	/** The type the bytes really are, whatever the upload claims; null for anything else. */
	static String typeOf(byte[] b) {
		if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
			return "image/jpeg";
		}
		if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G' && b[4] == 0x0D && b[5] == 0x0A
				&& b[6] == 0x1A && b[7] == 0x0A) {
			return "image/png";
		}
		if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B'
				&& b[11] == 'P') {
			return "image/webp";
		}
		return null;
	}
}
