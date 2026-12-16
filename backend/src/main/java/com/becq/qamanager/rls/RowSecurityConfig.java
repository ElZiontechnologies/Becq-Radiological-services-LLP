package com.becq.qamanager.rls;

import javax.sql.DataSource;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Wraps the application's DataSource so every connection carries the signed-in user (see RowSecurityDataSource). */
@Configuration
class RowSecurityConfig {

	@Bean
	static BeanPostProcessor rowSecurityDataSourceWrapper() {
		return new BeanPostProcessor() {
			@Override
			public Object postProcessAfterInitialization(Object bean, String beanName) {
				return bean instanceof DataSource dataSource && !(bean instanceof RowSecurityDataSource)
						? new RowSecurityDataSource(dataSource) : bean;
			}
		};
	}
}
