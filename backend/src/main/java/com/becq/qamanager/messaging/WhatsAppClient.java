package com.becq.qamanager.messaging;

import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

/**
 * Talks to the WhatsApp service (whatsapp-service/, open-wa) running on the same server. Without a token configured,
 * WhatsApp is reported as not set up and nothing is sent.
 */
@Component
public class WhatsAppClient {

	/** A send that did not go through, with the reason to show. */
	public static class SendFailed extends RuntimeException {
		SendFailed(String message) {
			super(message);
		}
	}

	private final RestClient http;
	private final boolean configured;

	public WhatsAppClient(@Value("${WHATSAPP_SERVICE_URL:http://127.0.0.1:3010}") String url,
			@Value("${WHATSAPP_SERVICE_TOKEN:}") String token) {
		this.configured = !token.isBlank();
		var factory = new SimpleClientHttpRequestFactory();
		factory.setConnectTimeout(Duration.ofSeconds(3));
		factory.setReadTimeout(Duration.ofSeconds(45));
		this.http = RestClient.builder().baseUrl(url).requestFactory(factory).defaultHeader("X-Service-Token", token).build();
	}

	public boolean configured() {
		return configured;
	}

	/** STATUS: NOT_SET_UP, OFFLINE (service not running), STARTING, NEEDS_QR, CONNECTED, DISCONNECTED or ERROR. */
	@SuppressWarnings("unchecked")
	public Map<String, Object> status() {
		if (!configured) {
			return Map.of("status", "NOT_SET_UP");
		}
		try {
			return http.get().uri("/status").retrieve().body(Map.class);
		}
		catch (RuntimeException ex) {
			return Map.of("status", "OFFLINE");
		}
	}

	/** The text to show as a QR code for linking BECQ's phone, or null when there is none. */
	@SuppressWarnings("unchecked")
	public String qr() {
		if (!configured) {
			return null;
		}
		try {
			Map<String, Object> body = http.get().uri("/qr").retrieve().body(Map.class);
			return body == null ? null : (String) body.get("qr");
		}
		catch (RuntimeException ex) {
			return null;
		}
	}

	public void send(String mobile, String text) {
		if (!configured) {
			throw new SendFailed("WhatsApp is not set up on this server");
		}
		try {
			http.post().uri("/send").body(Map.of("to", mobile, "text", text)).retrieve().toBodilessEntity();
		}
		catch (RestClientResponseException ex) {
			Map<?, ?> body = ex.getResponseBodyAs(Map.class);
			throw new SendFailed(body != null && body.get("error") != null ? String.valueOf(body.get("error")) : "WhatsApp refused the message");
		}
		catch (RuntimeException ex) {
			throw new SendFailed("The WhatsApp service is not running");
		}
	}
}
