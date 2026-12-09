package com.becq.qamanager.settings;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Puts the module check in front of every API call. */
@Configuration
class ModuleAccessConfig implements WebMvcConfigurer {

	private final ModuleAccess access;

	ModuleAccessConfig(ModuleAccess access) {
		this.access = access;
	}

	@Override
	public void addInterceptors(InterceptorRegistry registry) {
		registry.addInterceptor(new ModuleAccessInterceptor(access)).addPathPatterns("/api/**");
	}
}
