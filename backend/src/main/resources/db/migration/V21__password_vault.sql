-- Password Management: the locked vault of client portal passwords.

-- Users the Admin has ticked. Admins always have access and are not listed here.
CREATE TABLE vault_access (
    user_id    BIGINT PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    granted_by BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Google Authenticator of an Admin. Secrets are stored encrypted.
-- A pending secret becomes the active one only after a code from it has been entered.
CREATE TABLE vault_authenticator (
    user_id        BIGINT PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    secret_enc     BYTEA,
    pending_enc    BYTEA,
    activated_at   TIMESTAMPTZ,
    last_used_step BIGINT,
    CONSTRAINT vault_authenticator_has_secret CHECK (secret_enc IS NOT NULL OR pending_enc IS NOT NULL),
    CONSTRAINT vault_authenticator_activation CHECK ((secret_enc IS NULL) = (activated_at IS NULL))
);

-- Wrong codes in a row, per user who typed them
CREATE TABLE vault_attempt (
    user_id         BIGINT PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until    TIMESTAMPTZ,
    CONSTRAINT vault_attempt_count_valid CHECK (failed_attempts >= 0)
);

-- Portal logins of a client, or of one of its machines. The registration IDs stay in the CRM tables.
CREATE TABLE vault_credential (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id           BIGINT       NOT NULL REFERENCES client (id),
    equipment_id        BIGINT       REFERENCES equipment (id),
    portal              VARCHAR(20)  NOT NULL,
    login_url           VARCHAR(300),
    username            VARCHAR(150) NOT NULL,
    password_enc        BYTEA        NOT NULL,
    notes               VARCHAR(500),
    password_changed_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by          BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by          BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT vault_credential_portal_valid CHECK (portal IN ('AERB_ELORA', 'EMAIL', 'PACS_RIS', 'HIS', 'VENDOR', 'OTHER')),
    CONSTRAINT vault_credential_username_present CHECK (btrim(username) <> '')
);

CREATE INDEX vault_credential_client_idx ON vault_credential (client_id);
CREATE INDEX vault_credential_equipment_idx ON vault_credential (equipment_id);

-- Every opening, reveal, copy and change. Rows are never updated or deleted, so there are no
-- foreign keys: the row must stay as written even if the user or credential is removed.
CREATE TABLE vault_audit (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT,
    username      VARCHAR(64) NOT NULL,
    action        VARCHAR(30) NOT NULL,
    credential_id BIGINT,
    client_id     BIGINT,
    equipment_id  BIGINT,
    details       JSONB,
    ip_address    VARCHAR(45),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX vault_audit_created_at_idx ON vault_audit (created_at DESC);

CREATE FUNCTION vault_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'vault_audit is append-only';
END $$;

CREATE TRIGGER vault_audit_no_change BEFORE UPDATE OR DELETE ON vault_audit
    FOR EACH ROW EXECUTE FUNCTION vault_audit_append_only();
