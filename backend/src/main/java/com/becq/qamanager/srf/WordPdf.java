package com.becq.qamanager.srf;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import com.becq.qamanager.crm.common.ApiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Turns a Word file into a PDF that looks as Word shows it, with LibreOffice on the server. The files it needs while
 * converting are removed again; nothing is kept.
 */
@Component
class WordPdf {

	private static final Logger log = LoggerFactory.getLogger(WordPdf.class);

	/** Where the Windows installer puts it, without adding it to the PATH. */
	private static final Path WINDOWS = Path.of("C:/Program Files/LibreOffice/program/soffice.exe");

	private final String command;

	WordPdf(@Value("${app.srf.soffice:}") String configured) {
		command = !configured.isBlank() ? configured : Files.exists(WINDOWS) ? WINDOWS.toString() : "soffice";
	}

	// One at a time: each conversion starts a whole office program.
	synchronized byte[] convert(byte[] word) {
		Path folder = null;
		try {
			folder = Files.createTempDirectory("srf-pdf");
			Path source = Files.write(folder.resolve("reply.docx"), word);
			Process office = new ProcessBuilder(command,
					// A profile of its own, so an office window the user has open does not swallow the job.
					"-env:UserInstallation=" + folder.resolve("profile").toUri(), "--headless", "--convert-to", "pdf",
					"--outdir", folder.toString(), source.toString())
				.redirectOutput(ProcessBuilder.Redirect.DISCARD)
				.redirectError(ProcessBuilder.Redirect.DISCARD)
				.start();
			if (!office.waitFor(60, TimeUnit.SECONDS)) {
				office.descendants().forEach(ProcessHandle::destroyForcibly);
				office.destroyForcibly().waitFor();
				throw new IOException("LibreOffice took too long");
			}
			return Files.readAllBytes(folder.resolve("reply.pdf"));
		}
		catch (IOException ex) {
			log.warn("A Word file could not be shown as PDF with {}", command, ex);
			throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
					"This Word file cannot be shown here. Download it to see it", null);
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(ex);
		}
		finally {
			remove(folder);
		}
	}

	private static void remove(Path folder) {
		if (folder == null) {
			return;
		}
		try (Stream<Path> files = Files.walk(folder)) {
			files.sorted(Comparator.reverseOrder()).forEach((file) -> file.toFile().delete());
		}
		catch (IOException ex) {
			log.warn("Temporary files were left in {}", folder, ex);
		}
	}
}
