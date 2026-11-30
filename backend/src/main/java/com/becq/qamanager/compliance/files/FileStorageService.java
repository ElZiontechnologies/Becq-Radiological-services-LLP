package com.becq.qamanager.compliance.files;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceAudit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;

/**
 * Shared file storage for the whole app. Bytes go to the S3 bucket, details go to stored_file.
 * Other modules call {@link #store} inside their own save and keep the returned id.
 */
@Service
public class FileStorageService {

	private static final Logger log = LoggerFactory.getLogger(FileStorageService.class);
	private static final Pattern OWNER_FORMAT = Pattern.compile("^[a-z][a-z0-9_]{1,39}$");
	private static final Pattern UNSAFE_NAME_CHARS = Pattern.compile("[\\p{Cntrl}\"\\\\/:*?<>|]");

	private final S3Client s3;
	private final JdbcClient jdbc;
	private final TransactionTemplate tx;
	private final ComplianceAudit audit;
	private final FileStorageProperties props;

	public FileStorageService(S3Client s3, JdbcClient jdbc, TransactionTemplate tx, ComplianceAudit audit,
			FileStorageProperties props) {
		this.s3 = s3;
		this.jdbc = jdbc;
		this.tx = tx;
		this.audit = audit;
		this.props = props;
	}

	/** Checks the file, uploads it and records it. ownerEntity is the table it belongs to, e.g. "becq_authorisation". */
	public StoredFile store(MultipartFile upload, String ownerEntity, SessionUser user) {
		if (!OWNER_FORMAT.matcher(ownerEntity).matches()) {
			throw new IllegalArgumentException("Invalid owner entity: " + ownerEntity);
		}
		byte[] bytes = readAll(upload);
		FileType type = validate(bytes, props.maxBytes());
		String name = cleanName(upload.getOriginalFilename(), type);
		String key = ownerEntity + "/" + UUID.randomUUID() + type.extension();
		String sha256 = sha256(bytes);

		s3.putObject(b -> b.bucket(props.bucket()).key(key).contentType(type.contentType()), RequestBody.fromBytes(bytes));
		try {
			return tx.execute(status -> {
				long id = jdbc.sql("""
						INSERT INTO stored_file (s3_key, original_name, content_type, size_bytes, sha256, owner_entity, uploaded_by)
						VALUES (:key, :name, :type, :size, :sha, :owner, :user) RETURNING id""")
					.param("key", key)
					.param("name", name)
					.param("type", type.contentType())
					.param("size", (long) bytes.length)
					.param("sha", sha256)
					.param("owner", ownerEntity)
					.param("user", user.id())
					.query(Long.class)
					.single();
				audit.record(user.id(), "FILE_UPLOADED", "stored_file", id,
						Map.of("name", name, "owner", ownerEntity, "size", bytes.length));
				return find(id).orElseThrow();
			});
		}
		catch (RuntimeException ex) {
			// No row means no reference to the object, so remove it from the bucket again
			try {
				s3.deleteObject(b -> b.bucket(props.bucket()).key(key));
			}
			catch (RuntimeException cleanup) {
				log.warn("Could not remove orphaned S3 object {}", key, cleanup);
			}
			throw ex;
		}
	}

	public Optional<StoredFile> find(long id) {
		return jdbc.sql("""
				SELECT id, s3_key, original_name, content_type, size_bytes, sha256, owner_entity, uploaded_by, uploaded_at
				FROM stored_file WHERE id = :id""")
			.param("id", id)
			.query(StoredFile.class)
			.optional();
	}

	/** The file's bytes. The caller must close the stream. */
	public InputStream open(StoredFile file) {
		return s3.getObject(b -> b.bucket(props.bucket()).key(file.s3Key()));
	}

	/** Rejects empty, too large and unknown files. Package-private for tests. */
	static FileType validate(byte[] bytes, long maxBytes) {
		if (bytes.length == 0) {
			throw new FileRejectedException("The file is empty.");
		}
		if (bytes.length > maxBytes) {
			throw new FileRejectedException("The file is larger than " + (maxBytes / (1024 * 1024)) + " MB.");
		}
		return FileType.detect(bytes)
			.orElseThrow(() -> new FileRejectedException("Only PDF, JPG and PNG files can be uploaded."));
	}

	/** Keeps a readable name without path parts or characters that break downloads. Package-private for tests. */
	static String cleanName(String original, FileType type) {
		String name = original == null ? "" : original;
		name = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
		name = UNSAFE_NAME_CHARS.matcher(name).replaceAll("_").strip();
		if (name.isEmpty() || name.chars().allMatch(c -> c == '.')) {
			name = "file" + type.extension();
		}
		return name.length() > 200 ? name.substring(name.length() - 200) : name;
	}

	private static byte[] readAll(MultipartFile upload) {
		try {
			return upload.getBytes();
		}
		catch (IOException ex) {
			throw new FileRejectedException("The file could not be read. Try again.");
		}
	}

	private static String sha256(byte[] bytes) {
		try {
			return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
