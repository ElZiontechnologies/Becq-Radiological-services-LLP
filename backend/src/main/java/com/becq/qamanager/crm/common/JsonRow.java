package com.becq.qamanager.crm.common;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Types;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.jdbc.core.RowMapper;

/** Maps a row to JSON-ready values: column aliases become keys, dates become YYYY-MM-DD, times become UTC instants. */
public final class JsonRow implements RowMapper<Map<String, Object>> {

	public static final JsonRow MAPPER = new JsonRow();

	private JsonRow() {
	}

	@Override
	public Map<String, Object> mapRow(ResultSet rs, int rowNum) throws SQLException {
		ResultSetMetaData meta = rs.getMetaData();
		Map<String, Object> row = new LinkedHashMap<>();
		for (int i = 1; i <= meta.getColumnCount(); i++) {
			row.put(meta.getColumnLabel(i), value(rs, meta, i));
		}
		return row;
	}

	private static Object value(ResultSet rs, ResultSetMetaData meta, int i) throws SQLException {
		if (meta.getColumnType(i) == Types.DATE) {
			LocalDate date = rs.getObject(i, LocalDate.class);
			return date == null ? null : date.toString();
		}
		if ("timestamptz".equals(meta.getColumnTypeName(i))) {
			OffsetDateTime time = rs.getObject(i, OffsetDateTime.class);
			return time == null ? null : time.toInstant().toString();
		}
		Object value = rs.getObject(i);
		return value instanceof BigDecimal number ? new BigDecimal(number.stripTrailingZeros().toPlainString()) : value;
	}
}
