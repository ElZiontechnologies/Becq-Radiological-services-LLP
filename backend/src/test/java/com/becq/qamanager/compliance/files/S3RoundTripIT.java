package com.becq.qamanager.compliance.files;

import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** Needs the local S3 container (docker compose up -d). Skipped when it is not running. */
class S3RoundTripIT {

	private static final String ENDPOINT = "http://localhost:9000";

	@Test
	void uploadAndDownloadThroughS3Config() throws Exception {
		assumeTrue(reachable(), "local S3 container is not running");
		FileStorageProperties props = new FileStorageProperties(ENDPOINT, "ap-south-1", "becq-files", "test", "test-secret", 10_485_760);
		try (S3Client s3 = new S3Config().s3Client(props)) {
			byte[] pdf = "%PDF-1.7 round trip".getBytes(StandardCharsets.US_ASCII);
			String key = "test/round-trip.pdf";
			s3.putObject(b -> b.bucket(props.bucket()).key(key).contentType("application/pdf"), RequestBody.fromBytes(pdf));
			assertThat(s3.getObjectAsBytes(b -> b.bucket(props.bucket()).key(key)).asByteArray()).isEqualTo(pdf);
			s3.deleteObject(b -> b.bucket(props.bucket()).key(key));
		}
	}

	private static boolean reachable() {
		try {
			HttpURLConnection c = (HttpURLConnection) URI.create(ENDPOINT).toURL().openConnection();
			c.setConnectTimeout(1000);
			c.getResponseCode();
			return true;
		}
		catch (Exception ex) {
			return false;
		}
	}
}
