package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.reports.calculation.Evaluation;
import com.becq.qamanager.reports.calculation.Modality;
import com.becq.qamanager.reports.calculation.Overall;
import com.becq.qamanager.reports.calculation.ReportEvaluator;
import com.becq.qamanager.reports.calculation.TestStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * QA report workflow: draft → submitted → (returned →) reviewed → issued → superseded by an amendment. A report that will not be
 * issued is withdrawn, never deleted. A PASS or a FAIL is issued with a ULR, by a reviewer who did not test it.
 */
@Service
public class QaReportService {

	/** Which reports each list tab shows. */
	public enum Tab {
		ALL(EnumSet.allOf(ReportStatus.class)),
		REVIEW(EnumSet.of(ReportStatus.SUBMITTED)),
		ISSUED(EnumSet.of(ReportStatus.ISSUED)),
		DRAFTS(EnumSet.of(ReportStatus.DRAFT)),
		RETURNED(EnumSet.of(ReportStatus.RETURNED)),
		CLOSED(EnumSet.of(ReportStatus.SUPERSEDED, ReportStatus.WITHDRAWN));

		private final Set<ReportStatus> statuses;

		Tab(Set<ReportStatus> statuses) {
			this.statuses = statuses;
		}

		/** The statuses of this tab the user may see: those who do not test see issued and superseded reports only. */
		Set<ReportStatus> statusesFor(boolean tester) {
			if (tester) {
				return statuses;
			}
			Set<ReportStatus> shown = EnumSet.copyOf(statuses);
			shown.retainAll(ReportStatus.ISSUED_OR_SUPERSEDED);
			return shown;
		}
	}

	/** Tests of one modality: all of them, and those still being entered (draft or returned). */
	public record ModalityCount(Modality modality, long total, long inProgress) {
	}

	public record Page(List<ReportRepository.Summary> items, long total, int page, int size, Map<Tab, Long> counts) {
	}

	/** A machine and its latest issued reports, latest test first. */
	public record MachineReports(ReportMachine.Header machine, List<ReportView> reports) {
	}

	/** Issue dates and QA numbers follow the date in India, wherever the server runs. */
	private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
	private static final int MAX_READINGS_CHARS = 100_000;

	private final ReportRepository reports;
	private final ReportSettingsRepository settings;
	private final ReportEvaluator evaluator;
	private final JsonMapper mapper;
	private final ReportMachine machines;
	private final RegisterLink register;
	private final VisitLink visits;
	private final InstrumentLink instruments;

	QaReportService(ReportRepository reports, ReportSettingsRepository settings, ReportEvaluator evaluator,
			JsonMapper mapper, ReportMachine machines, RegisterLink register, VisitLink visits, InstrumentLink instruments) {
		this.reports = reports;
		this.settings = settings;
		this.evaluator = evaluator;
		this.mapper = mapper;
		this.machines = machines;
		this.register = register;
		this.visits = visits;
		this.instruments = instruments;
	}

	@Transactional(readOnly = true)
	public Page list(SessionUser user, Tab tab, Modality modality, String search, int page, int size) {
		boolean tester = ReportAccess.canTest(user);
		Set<ReportStatus> statuses = tab.statusesFor(tester);
		if (statuses.isEmpty()) {
			return new Page(List.of(), 0, page, size, Map.of());
		}
		Map<ReportStatus, Long> byStatus = reports.countByStatus();
		Map<Tab, Long> counts = new java.util.EnumMap<>(Tab.class);
		for (Tab t : Tab.values()) {
			Set<ReportStatus> shown = t.statusesFor(tester);
			if (!shown.isEmpty()) {
				counts.put(t, shown.stream().mapToLong(s -> byStatus.getOrDefault(s, 0L)).sum());
			}
		}
		return new Page(reports.search(statuses, modality, search, page, size),
				reports.count(statuses, modality, search), page, size, counts);
	}

	@Transactional(readOnly = true)
	public List<ModalityCount> countsByModality(SessionUser user) {
		if (!ReportAccess.canTest(user)) {
			throw new ReportExceptions.Forbidden("Only testers can see QA test counts.");
		}
		Map<Modality, ModalityCount> found = reports.countByModality();
		return java.util.Arrays.stream(Modality.values())
			.map(m -> found.getOrDefault(m, new ModalityCount(m, 0, 0)))
			.toList();
	}

	@Transactional(readOnly = true)
	public ReportView get(SessionUser user, long id) {
		ReportRecord report = reports.find(id).orElseThrow(ReportExceptions.NotFound::new);
		if (!ReportAccess.canView(user, report)) {
			throw new ReportExceptions.NotFound();
		}
		return view(user, report);
	}

	public Evaluation calculate(SessionUser user, Modality modality, JsonNode readings) {
		requireTester(user);
		return evaluator.evaluate(modality, readings);
	}

	/**
	 * Starts a draft for a machine ({@code equipmentId}) on the visit booked for it, by any tester. The report is tied to that machine and visit for good: its type comes from the machine, its front
	 * page is filled from the register and the visit, and its client, serial no., request and engineer cannot be
	 * changed.
	 */
	@Transactional
	public ReportView create(SessionUser user, Modality modality, Long equipmentId) {
		requireTester(user);
		if (equipmentId == null) {
			throw new ReportExceptions.BadRequest("Choose the machine to test from the booked visits");
		}
		ReportMachine.Machine machine = machines.find(equipmentId)
			.orElseThrow(() -> new ReportExceptions.BadRequest("That machine is not in the Equipment Register"));
		if (machine.decommissioned()) {
			throw new ReportExceptions.BadRequest("That machine is decommissioned");
		}
		if (machine.modality() == null) {
			throw new ReportExceptions.BadRequest("QA tests do not cover this type of machine");
		}
		if (modality != null && modality != machine.modality()) {
			throw new ReportExceptions.BadRequest("The test type does not match the machine");
		}
		VisitLink.Visit visit = visits.forMachine(equipmentId)
			.orElseThrow(() -> new ReportExceptions.BadRequest("No visit is booked for this machine's QA test"));
		// One test per machine per visit: asking again (a second click, a colleague) opens the one already started.
		Optional<Long> open = reports.openTest(visit.id(), equipmentId);
		if (open.isPresent()) {
			return get(user, open.get());
		}
		modality = machine.modality();
		ReportDetails details = withVisit(machine.details(), visit);
		JsonNode readings = evaluator.defaults(modality);
		// After a failed issue, the machine's next test is its retest and names the report that failed.
		Long retestOf = reports.failedIssue(equipmentId).orElse(null);
		long id = reports.insert(nextQaNo(), modality, details, readings,
				evaluator.evaluate(modality, readings).overall(), null, null, equipmentId, visit.id(), retestOf,
				user.id(), user.name());
		return get(user, id);
	}

	/** The machines of a type that are waiting on a booked visit, to start a test from. */
	@Transactional(readOnly = true)
	public List<VisitLink.Assigned> assignedVisits(SessionUser user, Modality modality) {
		requireTester(user);
		return visits.waiting(modality);
	}

	/** Header of a machine and its latest issued reports (at most {@code limit}), for its QR code. */
	@Transactional(readOnly = true)
	public MachineReports machineReports(SessionUser user, long equipmentId, int limit) {
		ReportMachine.Header machine = machines.header(equipmentId).orElseThrow(ReportExceptions.NotFound::new);
		List<ReportView> issued = reports.issuedForMachine(equipmentId, limit).stream()
			.filter(r -> ReportAccess.canView(user, r))
			.map(r -> view(user, r))
			.toList();
		return new MachineReports(machine, issued);
	}

	@Transactional
	public ReportView save(SessionUser user, long id, int rowVersion, ReportDetails details, JsonNode readings) {
		ReportRecord report = editable(user, id);
		details = instruments.fromRegister(keepVisit(report, keepMachine(report, details)));
		JsonNode normalised = evaluator.normalise(report.modality(), readings);
		if (mapper.writeValueAsString(normalised).length() > MAX_READINGS_CHARS) {
			throw new ReportExceptions.BadRequest("The readings are too large to save");
		}
		Overall overall = evaluator.evaluate(report.modality(), normalised).overall();
		if (!reports.saveDraft(id, rowVersion, details, normalised, overall)) {
			throw new ReportExceptions.Conflict("This report was changed by someone else. Reload it to see the changes.");
		}
		return get(user, id);
	}

	/** A draft or returned report that will not be issued: it stays, with its number and the reason, as withdrawn. */
	@Transactional
	public ReportView withdraw(SessionUser user, long id, String reason) {
		ReportRecord report = visible(user, id);
		if (!ReportAccess.canWithdraw(user, report)) {
			throw ReportStatus.EDITABLE.contains(report.status())
					? new ReportExceptions.Forbidden("Only who started this report, the visit's engineer or a reviewer can withdraw it")
					: new ReportExceptions.Conflict("This report is " + report.status().name().toLowerCase() + " and can no longer be withdrawn");
		}
		reports.withdraw(id, reason.trim(), user.name());
		return get(user, id);
	}

	@Transactional
	public ReportView submit(SessionUser user, long id) {
		ReportRecord report = visible(user, id);
		if (!ReportStatus.EDITABLE.contains(report.status())) {
			throw new ReportExceptions.Conflict("This report is " + report.status().name().toLowerCase() + " and can no longer be changed");
		}
		if (report.visitCancelled()) {
			throw new ReportExceptions.Conflict("The visit of this test was cancelled in the Scheduler");
		}
		if (!ReportAccess.canSubmit(user, report)) {
			throw new ReportExceptions.Forbidden(report.visitId() != null
					? "The visit of this test was cancelled in the Scheduler"
					: report.isAmendment() ? "Only an administrator or technical manager can submit an amendment"
							: "This test was not started from a visit. Start the test again from the machine's visit");
		}
		// The report names the engineer the visit is assigned to now and the instruments as the register has them now.
		ReportDetails details = instruments.fromRegister(keepVisit(report, report.details()));
		requireReady(report, details);
		register.requireMachine(report);
		reports.saveDetails(id, details);
		reports.submit(id, user.id());
		return get(user, id);
	}

	@Transactional
	public ReportView returnToEngineer(SessionUser user, long id, String note) {
		reviewable(user, id);
		reports.returnToEngineer(id, note.trim());
		return get(user, id);
	}

	/** Passes the technical review of a submitted report; it is then signed and issued by {@link #authorise}. */
	@Transactional
	public ReportView pass(SessionUser user, long id) {
		ReportRecord report = reviewable(user, id);
		if (report.reviewed()) {
			throw new ReportExceptions.Conflict("This report is already reviewed");
		}
		requireOther(user, report, "review");
		requireReady(report, instruments.fromRegister(report.details()));
		reports.pass(id, user.id(), user.name());
		return get(user, id);
	}

	/** Neither the review nor the signature is by someone who tested or prepared the report. */
	private static void requireOther(SessionUser user, ReportRecord report, String action) {
		if (!ReportAccess.submitterKnown(report)) {
			throw new ReportExceptions.Conflict("Who submitted this report is not recorded. Return it so it is submitted again");
		}
		if (ReportAccess.isTester(user, report)) {
			throw new ReportExceptions.Forbidden("You tested or prepared this report. Another administrator or technical manager must "
					+ action + " it");
		}
		if (report.visitCancelled()) {
			throw new ReportExceptions.Conflict("The visit of this test was cancelled in the Scheduler. Return it to the engineer.");
		}
	}

	/** The settings an issued report keeps: the signatory printed on it is who signed it. */
	private static ReportSettings signedBy(SessionUser user, ReportSettings s) {
		if (letters(user.name()).equals(letters(s.signatoryName()))) {
			return s;
		}
		// Another signatory's qualification, designation and signature image are not this person's.
		return new ReportSettings(s.companyName(), s.companyTagline(), s.companyAddress(), s.companyPhone(),
				s.companyEmail(), s.companyWebsite(), s.ulrPrefix(), s.ulrNext(), s.ulrDigits(), s.qaPrefix(),
				s.qaFrequencyMonths(), s.testStandard(), s.reportNotes(), user.name(), "",
				"ADMIN".equals(user.role()) ? "Administrator" : "Technical Manager", s.qrImageId(), null, s.sealImageId(),
				s.nablImageId(), s.companyGstin(), s.nablCertificate());
	}

	/** A name without case, spaces and full stops, to compare two spellings of it. */
	private static String letters(String name) {
		return name == null ? "" : name.toLowerCase(java.util.Locale.ROOT).replaceAll("[\\s.]+", "");
	}

	/**
	 * Signs and issues a reviewed report, passed or failed: assigns the ULR (or the next version of the amended ULR), locks
	 * it and records it in the ULR register (a pass also moves the machine's due date). Whoever tested it may not.
	 */
	@Transactional
	public ReportView authorise(SessionUser user, long id) {
		ReportRecord report = reviewable(user, id);
		requireOther(user, report, "sign");
		if (!report.reviewed()) {
			throw new ReportExceptions.Conflict("This report has not passed its technical review yet");
		}
		// Issued with the instruments as checked now, so the printed validity is the one the issue relied on.
		ReportDetails details = instruments.fromRegister(report.details());
		Evaluation evaluation = requireReady(report, details);
		reports.saveDetails(id, details);
		ReportSettings current = settings.get();

		String ulr;
		int version;
		if (report.isAmendment()) {
			ReportRecord original = reports.findForUpdate(report.amendOf()).orElseThrow(ReportExceptions.NotFound::new);
			if (original.status() != ReportStatus.ISSUED) {
				throw new ReportExceptions.Conflict("The report being amended is no longer the current issue");
			}
			ulr = original.ulr();
			version = original.version() + 1;
			reports.supersede(original.id());
		}
		else {
			if (current.ulrPrefix().isBlank()) {
				throw new ReportExceptions.NotReady(List.of("Set the ULR prefix in Settings → Report settings & ULR before issuing reports"));
			}
			ulr = settings.takeUlr();
			version = 1;
		}
		LocalDate issuedOn = LocalDate.now(INDIA);
		reports.issue(id, ulr, version, issuedOn, evaluation.overall(), mapper.valueToTree(evaluation),
				signedBy(user, current), user.id(), user.name());
		if (report.isAmendment()) {
			register.amended(report, report.amendOf(), ulr, evaluation.overall(), user);
		}
		else {
			register.issued(report, ulr, issuedOn, evaluation.overall(), user);
		}
		return get(user, id);
	}

	/** Starts a draft that will replace an issued report under the same ULR. */
	@Transactional
	public ReportView amend(SessionUser user, long id, String reason) {
		ReportRecord report = visible(user, id);
		if (!ReportAccess.canAmend(user, report)) {
			throw new ReportExceptions.Forbidden("Only an administrator or technical manager can amend an issued report");
		}
		if (reports.hasOpenAmendment(id)) {
			throw new ReportExceptions.Conflict("An amendment of this report is already in progress");
		}
		// A withdrawn amendment keeps its number, so another one of the same issue is numbered -2, -3…
		String base = report.qaNo().replaceFirst("-A\\d+(-\\d+)?$", "") + "-A" + report.version();
		String qaNo = base;
		for (int n = 2; reports.qaNoUsed(qaNo); n++) {
			qaNo = base + "-" + n;
		}
		long amendmentId = reports.insert(qaNo, report.modality(), report.details(), report.readings(),
				evaluator.evaluate(report.modality(), report.readings()).overall(), report.id(), reason.trim(),
				report.equipmentId(), null, report.retestOf(), user.id(), user.name());
		return get(user, amendmentId);
	}

	@Transactional
	public ReportView setEloraUploaded(SessionUser user, long id, boolean uploaded) {
		ReportRecord report = visible(user, id);
		if (!ReportAccess.canRecordElora(user, report)) {
			throw new ReportExceptions.Forbidden("You cannot change the eLORA status of this report");
		}
		reports.setEloraUploaded(id, uploaded ? LocalDate.now(INDIA) : null);
		return get(user, id);
	}

	/**
	 * Problems that stop a report from being submitted or issued; empty when it is ready. {@code d} has its instruments
	 * as the register has them now ({@link InstrumentLink#fromRegister}).
	 */
	static List<String> problems(ReportDetails d, Evaluation evaluation, LocalDate today) {
		List<String> problems = new ArrayList<>();
		if (blank(d.customerName())) {
			problems.add("Enter the client name");
		}
		if (blank(d.make()) || blank(d.model()) || blank(d.serialNo())) {
			problems.add("Enter the equipment make, model and serial no.");
		}
		if (d.testDate() == null) {
			problems.add("Enter the QA test date");
		}
		else if (d.testDate().isAfter(today)) {
			problems.add("The QA test date cannot be in the future");
		}
		else if (d.testDate().getYear() < 1950) {
			problems.add("Check the year of the QA test date");
		}
		if (blank(d.engineerName())) {
			problems.add("Enter who tested the equipment");
		}
		if (d.instruments().isEmpty()) {
			problems.add("Add the instruments used");
		}
		for (ReportDetails.Instrument instrument : d.instruments()) {
			String name = blank(instrument.name()) ? "An instrument" : instrument.name().trim();
			if (instrument.instrumentId() == null) {
				problems.add(blank(instrument.name()) ? "Choose every instrument from the instrument register"
						: name + " is not in the instrument register");
				continue;
			}
			if (instrument.validUntil() == null) {
				problems.add("Enter the calibration validity of " + name);
			}
			else if (d.testDate() != null && instrument.validUntil().isBefore(d.testDate())) {
				problems.add(name + " was out of calibration on the test date");
			}
			if (instrument.calibratedOn() != null && (instrument.calibratedOn().isAfter(today)
					|| instrument.validUntil() != null && instrument.calibratedOn().isAfter(instrument.validUntil()))) {
				problems.add("Check the calibrated-on date of " + name);
			}
		}
		if (evaluation.overall() == Overall.INCOMPLETE) {
			boolean pending = evaluation.tests().stream().flatMap(t -> t.results().stream())
				.anyMatch(r -> r.status() == TestStatus.PENDING);
			problems.add(pending ? "Some tests have no readings. Enter them, or mark the test Not applicable or Not feasible"
					: "No test was measured. Enter the readings of the tests done on this machine");
		}
		return problems;
	}

	private Evaluation requireReady(ReportRecord report, ReportDetails details) {
		List<String> wrong = evaluator.invalid(report.modality(), report.readings());
		if (!wrong.isEmpty()) {
			throw new ReportExceptions.NotReady(wrong);
		}
		Evaluation evaluation = evaluator.evaluate(report.modality(), report.readings());
		List<String> problems = problems(details, evaluation, LocalDate.now(INDIA));
		if (!problems.isEmpty()) {
			throw new ReportExceptions.NotReady(problems);
		}
		return evaluation;
	}

	private String nextQaNo() {
		String year = String.valueOf(LocalDate.now(INDIA).getYear()).substring(2);
		long number = reports.nextNumber("qa-" + year);
		return settings.get().qaPrefix() + "/" + year + "/" + String.format("%04d", number);
	}

	/** Loads a report the user may see and locks it until the transaction ends. */
	private ReportRecord visible(SessionUser user, long id) {
		ReportRecord report = reports.findForUpdate(id).orElseThrow(ReportExceptions.NotFound::new);
		if (!ReportAccess.canView(user, report)) {
			throw new ReportExceptions.NotFound();
		}
		return report;
	}

	private ReportRecord editable(SessionUser user, long id) {
		ReportRecord report = visible(user, id);
		if (!ReportAccess.canEdit(user, report)) {
			throw ReportStatus.EDITABLE.contains(report.status())
					? new ReportExceptions.Forbidden(report.visitCancelled() ? "The visit of this test was cancelled in the Scheduler"
							: report.visitId() != null ? "Your role can't change this test"
									: "Only the engineer who created this report or a reviewer can change it")
					: new ReportExceptions.Conflict("This report is " + report.status().name().toLowerCase() + " and can no longer be changed");
		}
		return report;
	}

	private ReportRecord reviewable(SessionUser user, long id) {
		ReportRecord report = visible(user, id);
		if (!ReportAccess.canAuthorise(user)) {
			throw new ReportExceptions.Forbidden("Only an administrator or technical manager can review reports");
		}
		if (!ReportAccess.canReview(user, report)) {
			throw new ReportExceptions.Conflict("This report is not waiting for review");
		}
		return report;
	}

	private static void requireTester(SessionUser user) {
		if (!ReportAccess.canTest(user)) {
			throw new ReportExceptions.Forbidden("Your role can view issued reports only");
		}
	}

	private ReportView view(SessionUser user, ReportRecord r) {
		boolean issued = ReportStatus.ISSUED_OR_SUPERSEDED.contains(r.status());
		Evaluation evaluation = issued ? mapper.treeToValue(r.evaluation(), Evaluation.class)
				: evaluator.evaluate(r.modality(), r.readings());
		ReportSettings shownSettings = issued ? mapper.treeToValue(r.issuedSettings(), ReportSettings.class) : settings.get();
		// A failed test does not move the machine's due date, so its report gives none.
		LocalDate nextDue = r.details().testDate() == null || evaluation.overall() == Overall.FAIL ? null
				: r.details().testDate().plusMonths(shownSettings.qaFrequencyMonths()).minusDays(1);
		var actions = new ReportView.Actions(ReportAccess.canEdit(user, r), ReportAccess.canWithdraw(user, r),
				ReportAccess.canSubmit(user, r), ReportAccess.canReview(user, r), ReportAccess.canPass(user, r), ReportAccess.canIssue(user, r),
				ReportAccess.canAmend(user, r), ReportAccess.canRecordElora(user, r));
		List<ReportRepository.Retest> retests = r.ulr() == null ? List.of()
				: reports.retestsOf(r.ulr()).stream().filter(t -> ReportAccess.canView(user, t.status())).toList();
		return new ReportView(r.id(), r.qaNo(), r.modality(), r.modality().displayName(), r.modality().equipmentType(),
				r.status(), r.isAmendment() ? "Amendment" : "Original", r.details(), r.readings(), evaluation,
				r.ulr(), r.version(), r.amendOf(), r.amendOfUlr(), r.amendReason(), r.reviewNote(), r.issuedOn(),
				nextDue, r.authorisedByName(), r.eloraUploadedOn(), r.createdByName(), r.createdAt(), r.updatedAt(),
				r.rowVersion(), shownSettings, actions, r.equipmentId(), r.visitId(), r.retestOf(), r.retestOfUlr(),
				retests, r.withdrawnReason(), r.withdrawnByName(), r.reviewedByName(), r.reviewedOn());
	}

	/**
	 * A report tied to a machine keeps the client and serial no. it was started with, whatever the form sends, so it
	 * can never come to describe another machine.
	 */
	private static ReportDetails keepMachine(ReportRecord report, ReportDetails d) {
		if (report.equipmentId() == null) {
			return d;
		}
		ReportDetails kept = report.details();
		return new ReportDetails(d.requestNo(), d.requestDate(), kept.customerName(), d.customerAddress(),
				d.customerGstin(), d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), d.make(),
				d.model(), d.equipmentId(), kept.serialNo(), d.maxKvp(), d.maxMas(), d.testDate(), d.engineerName(),
				d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(), d.workingCondition(),
				d.remarks(), d.instruments());
	}

	/**
	 * A report started from a visit keeps the visit's request and names the engineer the visit is assigned to now,
	 * whatever the form sends.
	 */
	private ReportDetails keepVisit(ReportRecord report, ReportDetails d) {
		if (report.visitId() == null) {
			return d;
		}
		return visits.find(report.visitId()).map(visit -> withVisit(d, visit)).orElse(d);
	}

	private static ReportDetails withVisit(ReportDetails d, VisitLink.Visit visit) {
		return new ReportDetails(visit.requestNo(), visit.requestDate(), d.customerName(), d.customerAddress(),
				d.customerGstin(), d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), d.make(),
				d.model(), d.equipmentId(), d.serialNo(), d.maxKvp(), d.maxMas(), d.testDate(), visit.engineerName(),
				d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(), d.workingCondition(),
				d.remarks(), d.instruments());
	}

	private static boolean blank(String value) {
		return value == null || value.isBlank();
	}
}
