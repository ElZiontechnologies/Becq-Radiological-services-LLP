package com.becq.qamanager.accounts;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * A plain .xlsx workbook (Office Open XML) with no library: text cells are inline strings, so nothing a client typed
 * is ever read as a formula; numbers are numbers, so Excel can add them up. The first row of every sheet is bold.
 */
final class XlsxWriter {

	record Sheet(String name, List<String> header, List<List<Object>> rows) {
	}

	private XlsxWriter() {
	}

	static byte[] write(List<Sheet> sheets) {
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
			StringBuilder types = new StringBuilder("""
					<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
					<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
					<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
					<Default Extension="xml" ContentType="application/xml"/>
					<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
					<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
					""");
			StringBuilder workbook = new StringBuilder("""
					<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
					<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>""");
			StringBuilder rels = new StringBuilder("""
					<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
					<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">""");
			for (int n = 1; n <= sheets.size(); n++) {
				types.append("<Override PartName=\"/xl/worksheets/sheet").append(n).append(".xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>");
				workbook.append("<sheet name=\"").append(xml(sheets.get(n - 1).name())).append("\" sheetId=\"").append(n)
					.append("\" r:id=\"rId").append(n).append("\"/>");
				rels.append("<Relationship Id=\"rId").append(n)
					.append("\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet")
					.append(n).append(".xml\"/>");
			}
			rels.append("<Relationship Id=\"rId").append(sheets.size() + 1)
				.append("\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>");
			put(zip, "[Content_Types].xml", types.append("</Types>").toString());
			put(zip, "_rels/.rels", """
					<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
					<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>""");
			put(zip, "xl/workbook.xml", workbook.append("</sheets></workbook>").toString());
			put(zip, "xl/_rels/workbook.xml.rels", rels.append("</Relationships>").toString());
			put(zip, "xl/styles.xml", """
					<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
					<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>""");
			for (int n = 1; n <= sheets.size(); n++) {
				put(zip, "xl/worksheets/sheet" + n + ".xml", sheet(sheets.get(n - 1)));
			}
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		return bytes.toByteArray();
	}

	private static String sheet(Sheet sheet) {
		StringBuilder out = new StringBuilder("""
				<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
				<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>""");
		List<List<Object>> all = new ArrayList<>();
		all.add(new ArrayList<>(sheet.header()));
		all.addAll(sheet.rows());
		for (int r = 0; r < all.size(); r++) {
			out.append("<row r=\"").append(r + 1).append("\">");
			List<Object> row = all.get(r);
			for (int c = 0; c < row.size(); c++) {
				Object value = row.get(c);
				if (value == null) {
					continue;
				}
				String ref = column(c) + (r + 1);
				String style = r == 0 ? " s=\"1\"" : "";
				if (value instanceof Number number) {
					String plain = number instanceof BigDecimal big ? big.toPlainString() : number.toString();
					out.append("<c r=\"").append(ref).append('"').append(style).append("><v>").append(plain).append("</v></c>");
				}
				else {
					out.append("<c r=\"").append(ref).append('"').append(style).append(" t=\"inlineStr\"><is><t xml:space=\"preserve\">")
						.append(xml(value.toString())).append("</t></is></c>");
				}
			}
			out.append("</row>");
		}
		return out.append("</sheetData></worksheet>").toString();
	}

	/** 0 → A, 25 → Z, 26 → AA. */
	static String column(int index) {
		StringBuilder name = new StringBuilder();
		for (int n = index + 1; n > 0; n = (n - 1) / 26) {
			name.insert(0, (char) ('A' + (n - 1) % 26));
		}
		return name.toString();
	}

	/** XML-safe text; control characters that XML 1.0 forbids are dropped. */
	static String xml(String text) {
		StringBuilder out = new StringBuilder(text.length());
		for (char ch : text.toCharArray()) {
			switch (ch) {
				case '&' -> out.append("&amp;");
				case '<' -> out.append("&lt;");
				case '>' -> out.append("&gt;");
				case '"' -> out.append("&quot;");
				default -> {
					if (ch >= 0x20 || ch == '\t' || ch == '\n' || ch == '\r') {
						out.append(ch);
					}
				}
			}
		}
		return out.toString();
	}

	private static void put(ZipOutputStream zip, String name, String content) throws IOException {
		zip.putNextEntry(new ZipEntry(name));
		zip.write(content.strip().getBytes(StandardCharsets.UTF_8));
		zip.closeEntry();
	}
}
