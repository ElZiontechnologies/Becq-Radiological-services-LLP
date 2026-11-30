package com.becq.qamanager.compliance.files;

import java.net.URI;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3ClientBuilder;

@Configuration
@EnableConfigurationProperties(FileStorageProperties.class)
class S3Config {

	@Bean(destroyMethod = "close")
	S3Client s3Client(FileStorageProperties props) {
		S3ClientBuilder builder = S3Client.builder()
			.httpClient(UrlConnectionHttpClient.create())
			.region(Region.of(props.region()))
			.credentialsProvider(credentials(props));
		if (props.endpoint() != null && !props.endpoint().isBlank()) {
			// MinIO in development needs path-style URLs (http://host:9000/bucket/key)
			builder.endpointOverride(URI.create(props.endpoint())).forcePathStyle(true);
		}
		return builder.build();
	}

	/** Keys from .env when given, otherwise the server's own AWS credentials (e.g. an instance role). */
	private static AwsCredentialsProvider credentials(FileStorageProperties props) {
		if (props.accessKey() != null && !props.accessKey().isBlank()) {
			return StaticCredentialsProvider.create(AwsBasicCredentials.create(props.accessKey(), props.secretKey()));
		}
		return DefaultCredentialsProvider.builder().build();
	}
}
