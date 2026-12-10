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
import org.xml.sax.SAXException;

/**
 * The SRF as a Word document: BECQ's own form (resources/srf/form.docx, which holds the letterhead, notes and
 * signature box) with its table cells filled in.
 */
final class SrfWord {

	static final String TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

	private static final String W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
	private static final String BODY = "word/document.xml";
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

		// One copy of the form's equipment row per machine.
		Element blank = children(tables.get(1), "tr").get(1);
		for (Map<String, Object> machine : (List<Map<String, Object>>) srf.get("equipment")) {
			Element row = (Element) blank.cloneNode(true);
			int column = 0;
			for (String key : List.of("type", "make", "model", "serialNo", "qaFrequency", "remarks")) {
				set(cell(row, column++), text(machine.get(key)));
			}
			tables.get(1).insertBefore(row, blank);
		}
		tables.get(1).removeChild(blank);

		Element statements = children(tables.get(2), "tr").get(0);
		labelled(cell(statements, 0), "Statement of Conformity:", text(srf.get("conformityText")));
		labelled(cell(statements, 1), "Decision Rule:", text(srf.get("decisionRule")));

		List<Element> evaluation = children(tables.get(3), "tr");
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

		ByteArrayOutputStream out = new ByteArrayOutputStream();
		TransformerFactory transformers = TransformerFactory.newInstance();
		transformers.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
		transformers.newTransformer().transform(new DOMSource(document), new StreamResult(out));
		return out.toByteArray();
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
