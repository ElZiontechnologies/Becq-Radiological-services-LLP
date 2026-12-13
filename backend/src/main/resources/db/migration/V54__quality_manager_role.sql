-- Quality Managers sign in to look after Compliance: test instrument calibrations and AERB certificates (PRD roles).
ALTER TABLE app_user DROP CONSTRAINT app_user_role_valid;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_valid
    CHECK (role IN ('ADMIN', 'TECHNICAL_MANAGER', 'QUALITY_MANAGER', 'ENGINEER', 'ACCOUNTS', 'VIEWER'));
