-- Compliance module (Module 10). V20 and up belong to Compliance; CRM uses the numbers below V20.

-- Every change made in the Compliance module. Rows are never updated or deleted.
CREATE TABLE compliance_audit (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    action     VARCHAR(30) NOT NULL,
    entity     VARCHAR(40) NOT NULL,
    entity_id  BIGINT      NOT NULL,
    details    JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX compliance_audit_entity_idx ON compliance_audit (entity, entity_id, created_at DESC);
CREATE INDEX compliance_audit_user_id_idx ON compliance_audit (user_id);

CREATE FUNCTION compliance_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'compliance_audit is append-only';
END $$;

CREATE TRIGGER compliance_audit_no_change BEFORE UPDATE OR DELETE ON compliance_audit
    FOR EACH ROW EXECUTE FUNCTION compliance_audit_append_only();

-- Uploaded files (AERB authorisations, calibration certificates, ...). The bytes live in S3 under s3_key.
CREATE TABLE stored_file (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    s3_key        VARCHAR(100) NOT NULL UNIQUE,
    original_name VARCHAR(200) NOT NULL,
    content_type  VARCHAR(50)  NOT NULL,
    size_bytes    BIGINT       NOT NULL,
    sha256        CHAR(64)     NOT NULL,
    owner_entity  VARCHAR(40)  NOT NULL,
    uploaded_by   BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    uploaded_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT stored_file_type_valid CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    CONSTRAINT stored_file_size_valid CHECK (size_bytes BETWEEN 1 AND 10485760),
    CONSTRAINT stored_file_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX stored_file_owner_idx ON stored_file (owner_entity);
CREATE INDEX stored_file_uploaded_by_idx ON stored_file (uploaded_by);
