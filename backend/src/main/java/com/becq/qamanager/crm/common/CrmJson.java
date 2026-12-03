package com.becq.qamanager.crm.common;

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import tools.jackson.databind.DeserializationFeature;

/**
 * A number with a fraction sent for a whole-number field (a QA frequency of 1.5 months, a machine id of 2.7) is
 * refused with a 400 instead of being cut down to 1 or 2, which would save a different value or pick another record.
 */
@Configuration
public class CrmJson {

	@Bean
	JsonMapperBuilderCustomizer wholeNumbersStayWhole() {
		return builder -> builder.disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT);
	}
}
