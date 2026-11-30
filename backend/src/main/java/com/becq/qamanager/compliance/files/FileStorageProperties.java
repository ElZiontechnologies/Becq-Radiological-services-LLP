package com.becq.qamanager.compliance.files;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** app.files.* in application.yml. An empty endpoint means real AWS S3. */
@ConfigurationProperties("app.files")
public record FileStorageProperties(String endpoint, String region, String bucket, String accessKey,
		String secretKey, long maxBytes) {
}
