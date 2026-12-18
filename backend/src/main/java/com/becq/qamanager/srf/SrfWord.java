package com.becq.qamanager.srf;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.TransformerException;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.SAXException;

/**
 * The SRF as a Word document: BECQ's own form (resources/srf/form.docx, which holds the letterhead, notes and
 * signature box) with its table cells filled in.
 */
final class SrfWord {

	static final String TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

	private static final String W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
	private static final String BODY = "word/document.xml";
	/** The least height of a machine's row: one or two lines of the form's 10 pt text. */
	private static final int MACHINE_ROW = 440;
	/** The least height of the name and address row: three lines of 12 pt. */
	private static final int NAME_ROW = 900;
	/** The least height of the box for the customer's own instruction. */
	private static final int INSTRUCTION_ROW = 600;
	/** The least height of the notes row, which leaves room to sign and seal. */
	private static final int NOTES_ROW = 1500;
	/** The largest text in the tables, in half points. */
	private static final int TEXT_SIZE = 21;
	/** The most space above or below a line of text, in twentieths of a point. */
	private static final int TEXT_GAP = 40;
	/** The form's capability rows, left then right. */
	private static final String[][] CAPABILITIES = { { "AERB_APPROVAL", "COMPETENT_PERSON" },
			{ "QA_DXE", "SUITABLE_EQUIPMENT" }, { "NABL_SCOPE", "ONSITE_TESTING" } };

	private SrfWord() {
	}

	/** `srf` is what {@link SrfService#get} answers. */
	static byte[] write(Map<String, Object> srf) {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		try (InputStream in = SrfWord.class.getResourceAsStream("/srf/form.docx");
				ZipInputStream form = new ZipInputStream(in);
				ZipOutputStream filled = new ZipOutputStream(out)) {
			for (ZipEntry entry = form.getNextEntry(); entry != null; entry = form.getNextEntry()) {
				byte[] part = form.readAllBytes();
				filled.putNextEntry(new ZipEntry(entry.getName()));
				filled.write(BODY.equals(entry.getName()) ? fill(part, srf) : part);
				filled.closeEntry();
			}
		}
		catch (IOException | ParserConfigurationException | SAXException | TransformerException ex) {
			throw new IllegalStateException("The SRF Word form could not be written", ex);
		}
		return out.toByteArray();
	}

	@SuppressWarnings("unchecked")
	private static byte[] fill(byte[] xml, Map<String, Object> srf)
			throws IOException, ParserConfigurationException, SAXException, TransformerException {
		DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
		factory.setNamespaceAware(true);
		factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
		Document document = factory.newDocumentBuilder().parse(new ByteArrayInputStream(xml));
		Element body = children(document.getDocumentElement(), "body").get(0);
		List<Element> tables = children(body, "tbl");

		List<Element> head = children(tables.get(0), "tr");
		set(cell(head.get(0), 1), text(srf.get("srfNo")));
		set(cell(head.get(0), 3),
				LocalDate.parse(text(srf.get("srfDate"))).format(DateTimeFormatter.ofPattern("dd-MM-yyyy")));
		set(cell(head.get(2), 0), text(srf.get("requesterName")) + "\n" + text(srf.get("requesterAddress")));
		set(cell(head.get(2), 1), text(srf.get("siteName")) + "\n" + text(srf.get("siteAddress")));

		// The form leaves room for a long address; the row only needs the lines the address really takes.
		setRowHeight(head.get(2), NAME_ROW);

		// One copy of the form's equipment row per machine.
		Element blank = children(tables.get(1), "tr").get(1);
		for (Map<String, Object> machine : (List<Map<String, Object>>) srf.get("equipment")) {
			Element row = (Element) blank.cloneNode(true);
			int column = 0;
			for (String key : List.of("type", "make", "model", "serialNo", "qaFrequency", "remarks")) {
				set(cell(row, column++), text(machine.get(key)));
			}
			// The form's blank row is tall; a machine only needs the height of its text, so many fit on the page.
			setRowHeight(row, MACHINE_ROW);
			keepWhole(row);
			tables.get(1).insertBefore(row, blank);
		}
		tables.get(1).removeChild(blank);

		Element statements = children(tables.get(2), "tr").get(0);
		labelled(cell(statements, 0), "Statement of Conformity:", text(srf.get("conformityText")));
		labelled(cell(statements, 1), "Decision Rule:", text(srf.get("decisionRule")));

		List<Element> evaluation = children(tables.get(3), "tr");
		// Tighter rows leave room for more machines above the capability block, which then stays on the first page.
		int[] evaluationHeights = { 340, 340, 600, 600, 600, 600 };
		for (int i = 0; i < evaluation.size() && i < evaluationHeights.length; i++) {
			setRowHeight(evaluation.get(i), evaluationHeights[i]);
		}
		for (int i = 0; i < CAPABILITIES.length; i++) {
			for (int side = 0; side < 2; side++) {
				Map<String, Object> item = null;
				for (Map<String, Object> c : (List<Map<String, Object>>) srf.get("capability")) {
					if (CAPABILITIES[i][side].equals(c.get("item"))) {
						item = c;
					}
				}
				Element row = evaluation.get(3 + i);
				set(cell(row, side * 3 + 1), item == null ? "" : Boolean.TRUE.equals(item.get("yes")) ? "YES" : "NO");
				set(cell(row, side * 3 + 2), item == null ? "" : text(item.get("remark")));
			}
		}

		// The capability block, the customer's instruction box and the notes with the customer's signature move to the
		// next page together: none is cut in two and the notes are never alone on a page.
		List<Element> evaluationRows = new ArrayList<>(evaluation);
		List<Element> instructionRows = children(tables.get(4), "tr");
		for (Element row : evaluationRows) {
			keepWhole(row);
			keepRowWithNext(row);
		}
		keepWhole(instructionRows.get(0));
		keepRowWithNext(instructionRows.get(0));
		keepWhole(instructionRows.get(1));
		keepRowWithNext(instructionRows.get(1));
		setRowHeight(instructionRows.get(1), INSTRUCTION_ROW);
		List<Element> paragraphs = children(body, "p");
		// The gap between the instruction box and the notes.
		keepWithNext(paragraphs.get(paragraphs.size() - 2));
		Element notes = children(tables.get(5), "tr").get(0);
		setRowHeight(notes, NOTES_ROW);
		keepRowWithNext(notes);
		for (Element row : children(tables.get(0), "tr")) {
			keepWhole(row);
		}

		tables.forEach(SrfWord::tighten);
		shrinkClosingParagraph(body);

		ByteArrayOutputStream out = new ByteArrayOutputStream();
		TransformerFactory transformers = TransformerFactory.newInstance();
		transformers.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
		transformers.newTransformer().transform(new DOMSource(document), new StreamResult(out));
		return out.toByteArray();
	}

	/**
	 * Word needs a paragraph after the last table. At the form's 12 pt it can fall onto a page of its own when the
	 * form is nearly full, so it is made one point high and the notes stay with it.
	 */
	private static void shrinkClosingParagraph(Element body) {
		List<Element> paragraphs = children(body, "p");
		Element last = paragraphs.get(paragraphs.size() - 1);
		Element properties = children(last, "pPr").stream().findFirst().orElse(null);
		if (properties == null) {
			return;
		}
		Element spacing = last.getOwnerDocument().createElementNS(W, "w:spacing");
		spacing.setAttributeNS(W, "w:after", "0");
		spacing.setAttributeNS(W, "w:line", "20");
		spacing.setAttributeNS(W, "w:lineRule", "exact");
		Element mark = children(properties, "rPr").stream().findFirst().orElse(null);
		properties.insertBefore(spacing, mark);
		if (mark != null) {
			for (String size : List.of("sz", "szCs")) {
				for (Element found : children(mark, size)) {
					found.setAttributeNS(W, "w:val", "4");
				}
			}
		}
	}

	/**
	 * Single line spacing, small gaps and slightly smaller text. A server without Calibri draws the form in a wider
	 * font that takes more lines, and the form still has to fit on one page.
	 */
	private static void tighten(Element table) {
		for (Element spacing : all(table, "spacing")) {
			for (String side : List.of("before", "after")) {
				String gap = spacing.getAttributeNS(W, side);
				if (!gap.isEmpty() && Integer.parseInt(gap) > TEXT_GAP) {
					spacing.setAttributeNS(W, "w:" + side, Integer.toString(TEXT_GAP));
				}
			}
			spacing.setAttributeNS(W, "w:line", "240");
			spacing.setAttributeNS(W, "w:lineRule", "auto");
		}
		for (String name : List.of("sz", "szCs")) {
			for (Element size : all(table, name)) {
				if (Integer.parseInt(size.getAttributeNS(W, "val")) > TEXT_SIZE) {
					size.setAttributeNS(W, "w:val", Integer.toString(TEXT_SIZE));
				}
			}
		}
	}

	/** Every element of this name, however deep. */
	private static List<Element> all(Element parent, String name) {
		NodeList nodes = parent.getElementsByTagNameNS(W, name);
		List<Element> found = new ArrayList<>();
		for (int i = 0; i < nodes.getLength(); i++) {
			found.add((Element) nodes.item(i));
		}
		return found;
	}

	/** A row that is never split by a page break. */
	private static void keepWhole(Element row) {
		Element properties = rowProperties(row);
		if (children(properties, "cantSplit").isEmpty()) {
			Element split = row.getOwnerDocument().createElementNS(W, "w:cantSplit");
			Element height = children(properties, "trHeight").stream().findFirst().orElse(null);
			if (height != null) {
				properties.insertBefore(split, height);
			}
			else {
				properties.appendChild(split);
			}
		}
	}

	/** The row's height is at least this many twentieths of a point, however tall the form made it. */
	private static void setRowHeight(Element row, int twips) {
		Element properties = rowProperties(row);
		for (Element old : children(properties, "trHeight")) {
			properties.removeChild(old);
		}
		Element height = row.getOwnerDocument().createElementNS(W, "w:trHeight");
		height.setAttributeNS(W, "w:val", Integer.toString(twips));
		properties.appendChild(height);
	}

	/** Every paragraph of the row stays on the page of the one after it. */
	private static void keepRowWithNext(Element row) {
		for (Element cell : children(row, "tc")) {
			children(cell, "p").forEach(SrfWord::keepWithNext);
		}
	}

	private static void keepWithNext(Element paragraph) {
		Element properties = children(paragraph, "pPr").stream().findFirst().orElse(null);
		if (properties == null) {
			properties = paragraph.getOwnerDocument().createElementNS(W, "w:pPr");
			paragraph.insertBefore(properties, paragraph.getFirstChild());
		}
		if (!children(properties, "keepNext").isEmpty()) {
			return;
		}
		Element keep = paragraph.getOwnerDocument().createElementNS(W, "w:keepNext");
		// Word reads paragraph properties in a fixed order: the style comes first, then keepNext.
		Element style = children(properties, "pStyle").stream().findFirst().orElse(null);
		properties.insertBefore(keep, style == null ? properties.getFirstChild() : style.getNextSibling());
	}

	private static Element rowProperties(Element row) {
		Element properties = children(row, "trPr").stream().findFirst().orElse(null);
		if (properties == null) {
			properties = row.getOwnerDocument().createElementNS(W, "w:trPr");
			// Row properties come after the table-level exceptions and before the first cell.
			Element first = children(row, "tc").get(0);
			row.insertBefore(properties, first);
		}
		return properties;
	}

	/** Replaces what a cell says, one paragraph per line, in the form's own font and alignment. */
	private static void set(Element cell, String value) {
		List<Element> paragraphs = children(cell, "p");
		Element model = paragraphs.get(0);
		Element style = runStyle(model);
		for (Element paragraph : paragraphs) {
			cell.removeChild(paragraph);
		}
		for (String line : value.split("\\R", -1)) {
			Element paragraph = (Element) model.cloneNode(false);
			children(model, "pPr").forEach((p) -> paragraph.appendChild(p.cloneNode(true)));
			paragraph.appendChild(run(paragraph.getOwnerDocument(), style, line));
			cell.appendChild(paragraph);
		}
	}

	/** A cell that reads label (in the form's bold) then value (without it). */
	private static void labelled(Element cell, String label, String value) {
		set(cell, label);
		Element paragraph = children(cell, "p").get(0);
		Element style = runStyle(paragraph);
		if (style != null) {
			style = (Element) style.cloneNode(true);
			for (String bold : List.of("b", "bCs")) {
				for (Element found : children(style, bold)) {
					style.removeChild(found);
				}
			}
		}
		paragraph.appendChild(run(paragraph.getOwnerDocument(), style, " " + value));
	}

	/** The formatting of the paragraph's text, else what its mark carries. */
	private static Element runStyle(Element paragraph) {
		for (Element run : children(paragraph, "r")) {
			for (Element style : children(run, "rPr")) {
				return style;
			}
		}
		for (Element properties : children(paragraph, "pPr")) {
			for (Element style : children(properties, "rPr")) {
				return style;
			}
		}
		return null;
	}

	private static Element run(Document document, Element style, String value) {
		Element run = document.createElementNS(W, "w:r");
		if (style != null) {
			run.appendChild(style.cloneNode(true));
		}
		Element text = document.createElementNS(W, "w:t");
		text.setAttributeNS(XMLConstants.XML_NS_URI, "xml:space", "preserve");
		// Control characters are not allowed in XML and would leave a file Word refuses to open.
		text.setTextContent(value.replaceAll("[\\p{Cntrl}&&[^\t]]", ""));
		run.appendChild(text);
		return run;
	}

	private static Element cell(Element row, int index) {
		return children(row, "tc").get(index);
	}

	private static List<Element> children(Element parent, String name) {
		List<Element> found = new ArrayList<>();
		for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
			if (node instanceof Element element && W.equals(element.getNamespaceURI())
					&& name.equals(element.getLocalName())) {
				found.add(element);
			}
		}
		return found;
	}

	private static String text(Object value) {
		return value == null ? "" : value.toString();
	}
}
