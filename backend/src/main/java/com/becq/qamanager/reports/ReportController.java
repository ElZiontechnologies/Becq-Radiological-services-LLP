package com.becq.qamanager.reports;

import java.util.Arrays;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.reports.calculation.Evaluation;
import com.becq.qamanager.reports.calculation.Modality;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/reports")
@Validated
public class ReportController {

	/** A new test, for a machine of the Equipment Register on the visit booked for it (its type is the machine's). */
	public record CreateRequest(Modality modality, @Positive Long equipmentId) {
	}

	public record SaveRequest(int rowVersion, @Valid @NotNull ReportDetails details, @NotNull JsonNode readings) {
	}

	public record CalculateRequest(@NotNull Modality modality, @NotNull JsonNode readings) {
	}

	/** {@code text}: the review note, the reason for an amendment (printed for the reader) or for a withdrawal. */
	public record NoteRequest(@NotBlank @Size(max = 1000) String text) {
	}

	public record EloraRequest(boolean uploaded) {
	}

	/** One test section for the entry form: its options and the readings a new report starts with. */
	public record TestDefinition(String key, String title, String tolerance, Object options, Object defaults) {
	}

	public record ModalityDefinition(Modality key, String name, String equipmentType, List<TestDefinition> tests) {
	}

	private final QaReportService service;
	private final ReportChoices choices;

	public ReportController(QaReportService service, ReportChoices choices) {
		this.service = service;
		this.choices = choices;
	}

	/** The drop-downs of the QA test form (clients, machines of this type, open requests, engineers, instruments). */
	@GetMapping("/choices")
	public ReportChoices.Choices choices(@AuthenticationPrincipal SessionUser user, @RequestParam Modality modality) {
		if (!ReportAccess.canTest(user)) {
			throw new ReportExceptions.Forbidden("Only testers fill in QA tests");
		}
		return choices.forModality(modality);
	}

	/** The machines of a type waiting on booked visits, shared by every tester: a test is started from one of them. */
	@GetMapping("/my-visits")
	public List<VisitLink.Assigned> myVisits(@AuthenticationPrincipal SessionUser user,
			@RequestParam(required = false) Modality modality) {
		return service.assignedVisits(user, modality);
	}

	@GetMapping("/modalities")
	public List<ModalityDefinition> modalities() {
		return Arrays.stream(Modality.values())
			.map(m -> new ModalityDefinition(m, m.displayName(), m.equipmentType(), m.tests().stream()
				.map(t -> new TestDefinition(t.key(), t.title(), t.tolerance(), t, t.defaults()))
				.toList()))
			.toList();
	}

	@GetMapping
	public QaReportService.Page list(@AuthenticationPrincipal SessionUser user,
			@RequestParam(defaultValue = "REVIEW") QaReportService.Tab tab,
			@RequestParam(required = false) Modality modality,
			@RequestParam(required = false) @Size(max = 100) String search,
			@RequestParam(defaultValue = "0") @Min(0) int page,
			@RequestParam(defaultValue = "25") @Min(1) @Max(100) int size) {
		return service.list(user, tab, modality, search, page, size);
	}

	@GetMapping("/modality-counts")
	public List<QaReportService.ModalityCount> modalityCounts(@AuthenticationPrincipal SessionUser user) {
		return service.countsByModality(user);
	}

	@PostMapping
	public ReportView create(@AuthenticationPrincipal SessionUser user, @Valid @RequestBody CreateRequest body) {
		return service.create(user, body.modality(), body.equipmentId());
	}

	/** A machine's two latest issued reports, for its QR code. Issued reports are open to every signed-in user. */
	@GetMapping("/machine/{equipmentId}")
	public QaReportService.MachineReports machineReports(@AuthenticationPrincipal SessionUser user,
			@PathVariable @Positive long equipmentId) {
		return service.machineReports(user, equipmentId, 2);
	}

	@GetMapping("/{id}")
	public ReportView get(@AuthenticationPrincipal SessionUser user, @PathVariable long id) {
		return service.get(user, id);
	}

	@PutMapping("/{id}")
	public ReportView save(@AuthenticationPrincipal SessionUser user, @PathVariable long id,
			@Valid @RequestBody SaveRequest body) {
		return service.save(user, id, body.rowVersion(), body.details(), body.readings());
	}

	/** A report is never deleted: one that will not be issued is withdrawn, with the reason. */
	@PostMapping("/{id}/withdraw")
	public ReportView withdraw(@AuthenticationPrincipal SessionUser user, @PathVariable long id,
			@Valid @RequestBody NoteRequest body) {
		return service.withdraw(user, id, body.text());
	}

	/** Results for readings as they are typed. Nothing is saved. */
	@PostMapping("/calculate")
	public Evaluation calculate(@AuthenticationPrincipal SessionUser user, @Valid @RequestBody CalculateRequest body) {
		return service.calculate(user, body.modality(), body.readings());
	}

	@PostMapping("/{id}/submit")
	public ReportView submit(@AuthenticationPrincipal SessionUser user, @PathVariable long id) {
		return service.submit(user, id);
	}

	@PostMapping("/{id}/return")
	public ReportView returnToEngineer(@AuthenticationPrincipal SessionUser user, @PathVariable long id,
			@Valid @RequestBody NoteRequest body) {
		return service.returnToEngineer(user, id, body.text());
	}

	/** Passes the technical review; signing and issuing is a separate step. */
	@PostMapping("/{id}/review")
	public ReportView review(@AuthenticationPrincipal SessionUser user, @PathVariable long id) {
		return service.pass(user, id);
	}

	@PostMapping("/{id}/authorise")
	public ReportView authorise(@AuthenticationPrincipal SessionUser user, @PathVariable long id) {
		return service.authorise(user, id);
	}

	@PostMapping("/{id}/amend")
	public ReportView amend(@AuthenticationPrincipal SessionUser user, @PathVariable long id,
			@Valid @RequestBody NoteRequest body) {
		return service.amend(user, id, body.text());
	}

	@PutMapping("/{id}/elora")
	public ReportView elora(@AuthenticationPrincipal SessionUser user, @PathVariable long id,
			@RequestBody EloraRequest body) {
		return service.setEloraUploaded(user, id, body.uploaded());
	}
}
