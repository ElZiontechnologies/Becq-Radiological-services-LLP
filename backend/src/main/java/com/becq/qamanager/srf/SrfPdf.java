package com.becq.qamanager.srf;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.Image;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.ColumnText;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfWriter;

/** The SRF on A4, laid out as BECQ's Word form: letterhead, the tables, the notes and the customer's signature box. */
final class SrfPdf {

	private static final Font TEXT = new Font(Font.HELVETICA, 8.5f);
	private static final Font BOLD = new Font(Font.HELVETICA, 8.5f, Font.BOLD);
	private static final Font TITLE = new Font(Font.HELVETICA, 12, Font.BOLD);
	private static final Font SMALL = new Font(Font.HELVETICA, 7, Font.NORMAL, Color.GRAY);
	private static final Color SHADE = new Color(232, 236, 244);

	private static final List<String[]> CAPABILITIES = List.of(
			new String[] { "AERB_APPROVAL", "AERB approval", "COMPETENT_PERSON", "Competent person for testing" },
			new String[] { "QA_DXE", "Person with QA-DXE", "SUITABLE_EQUIPMENT", "Availability of suitable equipment" },
			new String[] { "NABL_SCOPE", "Accreditation for the scope from NABL", "ONSITE_TESTING",
					"Testing at location requested by customer" });

	private SrfPdf() {
	}

	/** `srf` is what {@link SrfService#get} answers. */
	/** What the client adds when signing: the image of the signature and seal, and who and when. */
	record Signed(byte[] image, String name, String designation, String when) {
	}

	static byte[] write(Map<String, Object> srf) {
		return write(srf, null);
	}

	@SuppressWarnings("unchecked")
	static byte[] write(Map<String, Object> srf, Signed signed) {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		Document document = new Document(PageSize.A4, 36, 36, 24, 40);
		PdfWriter writer = PdfWriter.getInstance(document, out);
		String number = text(srf.get("srfNo"));
		writer.setPageEvent(new PdfPageEventHelper() {
			@Override
			public void onEndPage(PdfWriter w, Document d) {
				String footer = number + "  |  Page " + w.getPageNumber()
						+ (signed != null ? "  |  Electronically signed on " + signed.when()
							: "DRAFT".equals(srf.get("status")) ? "  |  DRAFT, not signed" : "");
				ColumnText.showTextAligned(w.getDirectContent(), Element.ALIGN_CENTER, new Phrase(footer, SMALL),
						d.getPageSize().getWidth() / 2, 22, 0);
			}
		});
		document.open();

		Image letterhead = letterhead();
		letterhead.scaleToFit(document.right() - document.left(), 120);
		letterhead.setAlignment(Element.ALIGN_CENTER);
		document.add(letterhead);
		Paragraph title = new Paragraph("SERVICE REQUEST FORM", TITLE);
		title.setAlignment(Element.ALIGN_CENTER);
		title.setSpacingAfter(4);
		document.add(title);

		PdfPTable head = table(1.1f, 2, 1.1f, 2);
		head.addCell(heading("SRF NO"));
		head.addCell(cell(number));
		head.addCell(heading("SRF DATE"));
		head.addCell(cell(LocalDate.parse(text(srf.get("srfDate"))).format(DateTimeFormatter.ofPattern("dd-MM-yyyy"))));
		document.add(head);

		PdfPTable parties = table(1, 1);
		parties.addCell(heading("REQUESTER NAME AND ADDRESS"));
		parties.addCell(heading("QA TEST TO BE CONDUCTED AT"));
		parties.addCell(cell(text(srf.get("requesterName")) + "\n" + text(srf.get("requesterAddress"))));
		parties.addCell(cell(text(srf.get("siteName")) + "\n" + text(srf.get("siteAddress"))));
		document.add(parties);

		PdfPTable equipment = table(2, 2.2f, 1.5f, 1.8f, 1.2f, 1.5f);
		for (String label : List.of("Type of the Equipment", "Make", "Model", "Serial no", "QA Frequency",
				"Any Other remarks")) {
			equipment.addCell(heading(label));
		}
		equipment.setHeaderRows(1);
		for (Map<String, Object> row : (List<Map<String, Object>>) srf.get("equipment")) {
			for (String key : List.of("type", "make", "model", "serialNo", "qaFrequency", "remarks")) {
				equipment.addCell(cell(text(row.get(key))));
			}
		}
		document.add(equipment);

		PdfPTable conformity = table(1, 1);
		conformity.addCell(labelled("Statement of Conformity: ", text(srf.get("conformityText"))));
		conformity.addCell(labelled("Decision Rule: ", text(srf.get("decisionRule"))));
		document.add(conformity);

		Map<String, Map<String, Object>> capability = new HashMap<>();
		((List<Map<String, Object>>) srf.get("capability")).forEach((c) -> capability.put(text(c.get("item")), c));
		PdfPTable evaluation = table(2.2f, 0.7f, 1.6f, 2.2f, 0.7f, 1.6f);
		evaluation.addCell(span(heading("Evaluation of capability and resources for meeting the customer requirement"), 6));
		evaluation.addCell(span(heading("Capability"), 3));
		evaluation.addCell(span(heading("Resources"), 3));
		for (int i = 0; i < 2; i++) {
			evaluation.addCell(heading("Description"));
			evaluation.addCell(heading("Yes/No"));
			evaluation.addCell(heading("Remark"));
		}
		for (String[] pair : CAPABILITIES) {
			for (int side = 0; side < 4; side += 2) {
				Map<String, Object> item = capability.get(pair[side]);
				evaluation.addCell(cell(pair[side + 1]));
				evaluation.addCell(cell(item == null ? "" : Boolean.TRUE.equals(item.get("yes")) ? "YES" : "NO"));
				evaluation.addCell(cell(item == null ? "" : text(item.get("remark"))));
			}
		}
		document.add(evaluation);

		PdfPTable instruction = table(1);
		instruction.addCell(heading("Any other instruction by customer"));
		PdfPCell blank = cell("");
		blank.setMinimumHeight(36);
		instruction.addCell(blank);
		document.add(instruction);

		PdfPTable closing = table(2.2f, 1);
		closing.setKeepTogether(true);
		closing.addCell(cell("""
				Note:
				- If customer does not request any test method, laboratory will perform the test based on AERB test protocol.
				- Equipment will be tested only if it is in good working condition, same to be verified at site before testing.
				- Sub-contracting will not be done by the laboratory as same is not applicable."""));
		closing.addCell(signature(signed));
		document.add(closing);

		document.close();
		return out.toByteArray();
	}

	/** The customer's box: the image fitted inside it and centred, then name, designation and time under it. */
	private static PdfPCell signature(Signed signed) {
		PdfPCell box = new PdfPCell();
		box.setPadding(4);
		box.setMinimumHeight(110);
		box.setHorizontalAlignment(Element.ALIGN_CENTER);
		if (signed == null) {
			box.addElement(new Paragraph(" ", TEXT));
			box.setVerticalAlignment(Element.ALIGN_BOTTOM);
			box.addElement(centred("Customer Sign & Seal", TEXT));
			return box;
		}
		try {
			Image image = Image.getInstance(signed.image());
			image.scaleToFit(150, 70);
			image.setAlignment(Element.ALIGN_CENTER);
			box.addElement(image);
		}
		catch (IOException ex) {
			throw new IllegalArgumentException("The signature image could not be read", ex);
		}
		box.addElement(centred(signed.name(), BOLD));
		box.addElement(centred(signed.designation(), TEXT));
		box.addElement(centred(signed.when(), SMALL));
		box.addElement(centred("Customer Sign & Seal", SMALL));
		return box;
	}

	private static Paragraph centred(String value, Font font) {
		Paragraph paragraph = new Paragraph(value, font);
		paragraph.setAlignment(Element.ALIGN_CENTER);
		return paragraph;
	}

	private static Image letterhead() {
		try (InputStream in = SrfPdf.class.getResourceAsStream("/srf/letterhead.png")) {
			return Image.getInstance(in.readAllBytes());
		}
		catch (IOException ex) {
			throw new IllegalStateException("The SRF letterhead could not be read", ex);
		}
	}

	private static PdfPTable table(float... widths) {
		PdfPTable table = new PdfPTable(widths);
		table.setWidthPercentage(100);
		table.setSpacingBefore(7);
		return table;
	}

	private static PdfPCell cell(String value) {
		return padded(new PdfPCell(new Phrase(value, TEXT)));
	}

	private static PdfPCell heading(String value) {
		PdfPCell cell = padded(new PdfPCell(new Phrase(value, BOLD)));
		cell.setBackgroundColor(SHADE);
		return cell;
	}

	private static PdfPCell labelled(String label, String value) {
		Phrase phrase = new Phrase(label, BOLD);
		phrase.add(new Phrase(value, TEXT));
		return padded(new PdfPCell(phrase));
	}

	private static PdfPCell padded(PdfPCell cell) {
		cell.setPadding(4);
		cell.setLeading(0, 1.25f);
		cell.setPaddingBottom(5);
		return cell;
	}

	private static PdfPCell span(PdfPCell cell, int columns) {
		cell.setColspan(columns);
		return cell;
	}

	private static String text(Object value) {
		return value == null ? "" : value.toString();
	}
}
