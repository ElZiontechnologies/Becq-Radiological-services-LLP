-- Settings module: BECQ's remaining company details, which modules each user may use, and a general activity log.

-- Printed on reports and invoices next to what accounts_profile already holds.
ALTER TABLE accounts_profile
    ADD COLUMN tagline             VARCHAR(160) NOT NULL DEFAULT 'AERB, Govt of India Authorized Service Provider',
    ADD COLUMN city                VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN state               VARCHAR(60)  NOT NULL DEFAULT 'Tamil Nadu',
    ADD COLUMN pincode             VARCHAR(6)   NOT NULL DEFAULT '',
    ADD COLUMN website             VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN aerb_authorisation  VARCHAR(60)  NOT NULL DEFAULT '',
    ADD COLUMN nabl_certificate    VARCHAR(60)  NOT NULL DEFAULT '';

-- Modules an administrator has opened to a user. Administrators always have every module and get no rows here.
CREATE TABLE user_module (
    user_id BIGINT      NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    module  VARCHAR(40) NOT NULL,
    PRIMARY KEY (user_id, module),
    CONSTRAINT user_module_known CHECK (module IN ('client-dashboard', 'equipment-register', 'service', 'srf', 'client-feedback',
        'scheduler', 'qa', 'reports', 'credential-manager', 'compliance', 'accounts'))
);

-- Everyone who can sign in today keeps every module, so nothing changes until an administrator says so.
INSERT INTO user_module (user_id, module)
SELECT u.id, m.module
FROM app_user u
CROSS JOIN (VALUES ('client-dashboard'), ('equipment-register'), ('service'), ('srf'), ('client-feedback'), ('scheduler'),
                   ('qa'), ('reports'), ('credential-manager'), ('compliance'), ('accounts')) AS m (module)
WHERE u.role <> 'ADMIN';

-- Changes made through Settings and Staff Management, shown in the audit log with sign-ins and compliance changes.
CREATE TABLE activity_log (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT       REFERENCES app_user (id) ON DELETE SET NULL,
    user_name  VARCHAR(120) NOT NULL,
    action     VARCHAR(300) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX activity_log_created_at_idx ON activity_log (created_at DESC);
