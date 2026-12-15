package com.becq.qamanager.reports.calculation;

import java.math.BigDecimal;
import java.util.List;

/** The equipment types BECQ tests, each with the sections of its report in printed order. */
public enum Modality {

	FIXED("Fixed Radiography", "Radiography (Fixed)",
			new CongruenceTest(), new BeamAlignmentTest(), new FocalSpotTest(),
			new KvpTimeTest(BigDecimal.valueOf(5), List.of("63 mA", "100 mA", "200 mA"), List.of("60", "70", "80", "90"), false),
			new FiltrationTest("90"),
			new LinearityTest("mA"),
			new ConsistencyTest(3, "20", List.of("60", "70", "80", "90"), "mGy"),
			new LeakageTest(180, "1", true),
			new SurveyTest(500, SurveyTest.RADIOGRAPHY)),

	MOBILE("Mobile & Portable Radiography", "Radiography (Mobile / Portable)",
			new CongruenceTest(), new BeamAlignmentTest(), new FocalSpotTest(),
			new KvpTimeTest(BigDecimal.valueOf(5), List.of(), List.of("60", "70", "80", "90"), true),
			new FiltrationTest("90"),
			new LinearityTest("mAs", "60", "mR"),
			new ConsistencyTest(3, "", List.of("60", "70", "80", "90"), "mR"),
			new LeakageTest(180, "1", true)),

	CARM("C-Arm", "Radiography (C-Arm)",
			new KvpTimeTest(BigDecimal.valueOf(5), List.of(), List.of(), true),
			new FiltrationTest("100"),
			new LinearityTest("mAs"),
			new ConsistencyTest(3),
			new LowContrastTest(), new HighContrastTest(), new TableTopTest(),
			new LeakageTest(180, "1", false)),

	CATH("Cath Lab", "Interventional Radiology (Cath Lab)",
			new KvpTimeTest(5),
			new FiltrationTest("110"),
			new LinearityTest("mA"),
			new ConsistencyTest(5),
			new LowContrastTest(), new HighContrastTest(), new TableTopTest(),
			new LeakageTest(180, "1", false),
			new SurveyTest(500, SurveyTest.CATH_LAB)),

	MAMMO("Mammography", "Mammography",
			new KvpTimeTest(1),
			new LinearityTest("mAs", "28", "mR"),
			new ConsistencyTest(3, "100", List.of(), "mR"),
			new LeakageTest(40, new BigDecimal("0.02"), false, true, "mAs"),
			new MammoHvlTest(), new PhantomTest(),
			new SurveyTest(650, SurveyTest.STANDARD)),

	IOPA("IOPA (Intra-oral)", "Dental Intra-oral (IOPA)",
			new KvpTimeTest(5),
			new FiltrationTest("70"),
			new LinearityTest(LinearityTest.TIMER, "60", "mR"),
			new ConsistencyTest(3, "", List.of(), "mR"),
			new LeakageTest(20, "0.25", true)),

	OPG("OPG", "Dental Panoramic (OPG)",
			new KvpTimeTest(5),
			new FiltrationTest("70"),
			new LinearityTest("mA", "70", "mR"),
			new ConsistencyTest(3, "", List.of(), "mR"),
			new LeakageTest(180, "1", true),
			new SurveyTest(650, SurveyTest.STANDARD)),

	CBCT("CBCT", "Dental CBCT",
			new KvpTimeTest(5),
			new FiltrationTest("70"),
			new LinearityTest("mA", "60", "mR"),
			new ConsistencyTest(3, "", List.of(), "mR"),
			new LeakageTest(180, "1", true),
			new CtdiTest(),
			new SurveyTest(650, SurveyTest.STANDARD)),

	BMD("BMD", "Bone Mineral Densitometer (BMD)",
			new SurveyTest(300, SurveyTest.BMD));

	private final String displayName;
	private final String equipmentType;
	private final List<QaTest<?>> tests;

	Modality(String displayName, String equipmentType, QaTest<?>... tests) {
		this.displayName = displayName;
		this.equipmentType = equipmentType;
		this.tests = List.of(tests);
	}

	public String displayName() {
		return displayName;
	}

	/** Printed as "Equipment Type" on the report. */
	public String equipmentType() {
		return equipmentType;
	}

	/** Report sections in printed order; the survey, when present, is always last. */
	public List<QaTest<?>> tests() {
		return tests;
	}
}
