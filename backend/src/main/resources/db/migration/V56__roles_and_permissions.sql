-- Roles carry what their users may do: one row per module and action. Replaces the per-user module ticks (user_module).
-- app_user.role stays the role's base_role, so the role checks written in each module keep working; a role's
-- permissions only narrow what that base role is allowed.

CREATE TABLE role (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    key         VARCHAR(80)  NOT NULL UNIQUE,
    name        VARCHAR(200) NOT NULL,
    base_role   VARCHAR(30)  NOT NULL,
    built_in    BOOLEAN      NOT NULL DEFAULT false,
    description VARCHAR(300) NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT role_base_valid CHECK (base_role IN ('ADMIN', 'TECHNICAL_MANAGER', 'QUALITY_MANAGER', 'ENGINEER', 'ACCOUNTS', 'VIEWER'))
);

CREATE UNIQUE INDEX role_name_unique ON role (lower(name));
-- One built-in role per base role: users created without a role_id get it.
CREATE UNIQUE INDEX role_built_in_base ON role (base_role) WHERE built_in;

CREATE TABLE role_permission (
    role_id BIGINT      NOT NULL REFERENCES role (id) ON DELETE CASCADE,
    module  VARCHAR(40) NOT NULL,
    action  VARCHAR(10) NOT NULL,
    PRIMARY KEY (role_id, module, action),
    CONSTRAINT role_permission_module_known CHECK (module IN ('client-dashboard', 'equipment-register', 'srf',
        'client-feedback', 'qa', 'reports', 'service', 'scheduler', 'credential-manager', 'compliance', 'accounts',
        'staff-management')),
    CONSTRAINT role_permission_action_known CHECK (action IN ('VIEW', 'CREATE', 'UPDATE', 'DELETE', 'EXPORT', 'APPROVE'))
);

INSERT INTO role (key, name, base_role, built_in) VALUES
    ('ADMIN', 'Administrator', 'ADMIN', true),
    ('TECHNICAL_MANAGER', 'Technical Manager', 'TECHNICAL_MANAGER', true),
    ('QUALITY_MANAGER', 'Quality Manager', 'QUALITY_MANAGER', true),
    ('ENGINEER', 'QA Engineer', 'ENGINEER', true),
    ('ACCOUNTS', 'Accounts', 'ACCOUNTS', true),
    ('VIEWER', 'Viewer', 'VIEWER', true);

-- Built-in roles get every module and action: what each one may really do is still decided by its role's own checks,
-- exactly as today for a user who has every module ticked.
INSERT INTO role_permission (role_id, module, action)
SELECT r.id, m.module, a.action
FROM role r
CROSS JOIN (VALUES ('client-dashboard'), ('equipment-register'), ('srf'), ('client-feedback'), ('qa'), ('reports'),
                   ('service'), ('scheduler'), ('credential-manager'), ('compliance'), ('accounts'),
                   ('staff-management')) AS m (module)
CROSS JOIN (VALUES ('VIEW'), ('CREATE'), ('UPDATE'), ('DELETE'), ('EXPORT'), ('APPROVE')) AS a (action)
WHERE r.built_in;

-- A user who did not have all 11 tickable modules keeps exactly the ones they had, through a role of their own.
-- Staff Management was never tickable (its manager parts follow the role), so they keep it as well.
INSERT INTO role (key, name, base_role, built_in)
SELECT 'custom-' || u.username,
       'Custom – ' || u.full_name
           || CASE WHEN count(*) OVER (PARTITION BY lower(u.full_name)) > 1 THEN ' (' || u.username || ')' ELSE '' END,
       u.role,
       false
FROM app_user u
WHERE u.role <> 'ADMIN'
  AND (SELECT count(*) FROM user_module um WHERE um.user_id = u.id) < 11;

INSERT INTO role_permission (role_id, module, action)
SELECT r.id, m.module, a.action
FROM role r
JOIN app_user u ON r.key = 'custom-' || u.username
JOIN (SELECT user_id, module FROM user_module
      UNION ALL
      SELECT id, 'staff-management' FROM app_user) AS m ON m.user_id = u.id
CROSS JOIN (VALUES ('VIEW'), ('CREATE'), ('UPDATE'), ('DELETE'), ('EXPORT'), ('APPROVE')) AS a (action)
WHERE NOT r.built_in;

ALTER TABLE app_user ADD COLUMN role_id BIGINT REFERENCES role (id);

UPDATE app_user u SET role_id = r.id FROM role r WHERE NOT r.built_in AND r.key = 'custom-' || u.username;
UPDATE app_user u SET role_id = r.id FROM role r WHERE u.role_id IS NULL AND r.built_in AND r.base_role = u.role;

ALTER TABLE app_user ALTER COLUMN role_id SET NOT NULL;
CREATE INDEX app_user_role_id_idx ON app_user (role_id);

DROP TABLE user_module;

-- Keeps app_user.role and role_id in step for rows written without going through Settings (the first administrator
-- created at start-up, tests): a new row without role_id gets its role's built-in role; a new role_id brings its
-- base role; a role changed on its own moves the user to that role's built-in role.
CREATE FUNCTION app_user_role_in_step() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.role_id IS NULL THEN
            SELECT id INTO NEW.role_id FROM role WHERE built_in AND base_role = NEW.role;
        ELSE
            SELECT base_role INTO NEW.role FROM role WHERE id = NEW.role_id;
        END IF;
    ELSIF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        SELECT base_role INTO NEW.role FROM role WHERE id = NEW.role_id;
    ELSIF NEW.role IS DISTINCT FROM OLD.role
          AND (SELECT base_role FROM role WHERE id = NEW.role_id) IS DISTINCT FROM NEW.role THEN
        SELECT id INTO NEW.role_id FROM role WHERE built_in AND base_role = NEW.role;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER app_user_role_in_step BEFORE INSERT OR UPDATE OF role, role_id ON app_user
    FOR EACH ROW EXECUTE FUNCTION app_user_role_in_step();
