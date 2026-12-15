package com.becq.qamanager.settings;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Puts the permission check in front of every API call. */
@Configuration
class ModuleAccessConfig implements WebMvcConfigurer {

	private final PermissionService permissions;

	ModuleAccessConfig(PermissionService permissions) {
		this.permissions = permissions;
	}

	@Override
	public void addInterceptors(InterceptorRegistry registry) {
		registry.addInterceptor(new ModuleAccessInterceptor(permissions)).addPathPatterns("/api/**");
	}
}
