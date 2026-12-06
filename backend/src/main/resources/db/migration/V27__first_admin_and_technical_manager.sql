-- Technical Managers review and authorise QA reports alongside administrators.
ALTER TABLE app_user DROP CONSTRAINT app_user_role_valid;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_valid
    CHECK (role IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER', 'ACCOUNTS', 'VIEWER'));

-- The first administrator is now created from the setup screen, which is audited.
ALTER TABLE auth_audit DROP CONSTRAINT auth_audit_event_valid;
ALTER TABLE auth_audit ADD CONSTRAINT auth_audit_event_valid
    CHECK (event IN ('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_LOCKED', 'LOGIN_THROTTLED', 'LOGOUT', 'ADMIN_CREATED'));
