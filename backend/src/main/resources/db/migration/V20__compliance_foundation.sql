-- Compliance module. Numbers from V20 upwards belong to Compliance; the other modules use the numbers below.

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

-- Uploaded certificates, kept in the database so backups cover them
CREATE TABLE stored_file (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    original_name VARCHAR(200) NOT NULL,
    content_type  VARCHAR(50)  NOT NULL,
    size_bytes    BIGINT       NOT NULL,
    sha256        CHAR(64)     NOT NULL,
    content       BYTEA        NOT NULL,
    owner_entity  VARCHAR(40)  NOT NULL,
    uploaded_by   BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    uploaded_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT stored_file_type_valid CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    CONSTRAINT stored_file_size_valid CHECK (size_bytes BETWEEN 1 AND 2097152),
    CONSTRAINT stored_file_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX stored_file_owner_idx ON stored_file (owner_entity);
CREATE INDEX stored_file_uploaded_by_idx ON stored_file (uploaded_by);

-- BECQ's AERB certificates
CREATE TABLE becq_authorisation (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    authorisation_type VARCHAR(100) NOT NULL,
    certificate_no     VARCHAR(60)  NOT NULL,
    valid_from         DATE         NOT NULL,
    valid_until        DATE         NOT NULL,
    file_id            BIGINT REFERENCES stored_file (id),
    remarks            VARCHAR(500),
    created_by         BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by         BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT becq_authorisation_type_present CHECK (btrim(authorisation_type) <> ''),
    CONSTRAINT becq_authorisation_certificate_no_present CHECK (btrim(certificate_no) <> ''),
    CONSTRAINT becq_authorisation_dates_valid CHECK (valid_until >= valid_from)
);

CREATE UNIQUE INDEX becq_authorisation_certificate_no_uq ON becq_authorisation (upper(certificate_no));
CREATE INDEX becq_authorisation_valid_until_idx ON becq_authorisation (valid_until);
CREATE INDEX becq_authorisation_file_id_idx ON becq_authorisation (file_id);

-- BECQ's testing equipments
CREATE TABLE instrument (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    instrument_type VARCHAR(80)  NOT NULL,
    make            VARCHAR(80)  NOT NULL,
    model           VARCHAR(80),
    serial_no       VARCHAR(60)  NOT NULL,
    range_text      VARCHAR(150),
    remarks         VARCHAR(500),
    valid_until     DATE,
    file_id         BIGINT REFERENCES stored_file (id),
    created_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT instrument_name_present CHECK (btrim(name) <> ''),
    CONSTRAINT instrument_serial_present CHECK (btrim(serial_no) <> '')
);

CREATE UNIQUE INDEX instrument_serial_uq ON instrument (upper(serial_no), upper(make));
CREATE INDEX instrument_file_id_idx ON instrument (file_id);
CREATE INDEX instrument_list_idx ON instrument (valid_until NULLS FIRST, name, id);

-- The two instruments on BECQ's reports
INSERT INTO instrument (name, instrument_type, make, model, serial_no, valid_until)
VALUES ('Multifunction Meter - Piranha 657', 'Multifunction meter', 'RTI, Sweden', 'Piranha 657', 'CB2-13060093', DATE '2027-06-20'),
       ('Solidose Probe', 'Probe', 'RTI, Sweden', NULL, '1310226', DATE '2027-06-20');
