-- Staff accounts that can sign in
CREATE TABLE app_user (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    role            VARCHAR(20)  NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    active          BOOLEAN      NOT NULL DEFAULT TRUE,
    failed_attempts INTEGER      NOT NULL DEFAULT 0,
    locked_until    TIMESTAMPTZ,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT app_user_username_format CHECK (username ~ '^[a-z0-9._-]{3,64}$'),
    CONSTRAINT app_user_role_valid CHECK (role IN ('ADMIN', 'ENGINEER', 'ACCOUNTS', 'VIEWER')),
    CONSTRAINT app_user_failed_attempts_valid CHECK (failed_attempts >= 0)
);

-- Every sign-in, failed attempt, lockout and sign-out
CREATE TABLE auth_audit (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    username   VARCHAR(64),
    event      VARCHAR(20) NOT NULL,
    ip_address VARCHAR(45),
    user_agent VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT auth_audit_event_valid CHECK (event IN ('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_LOCKED', 'LOGIN_THROTTLED', 'LOGOUT'))
);

CREATE INDEX auth_audit_created_at_idx ON auth_audit (created_at DESC);
CREATE INDEX auth_audit_user_id_idx ON auth_audit (user_id);
