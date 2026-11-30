-- NABL (CO-07 ... CO-13). Modality codes match the CRM equipment table.

-- CO-07: what BECQ is accredited to test, per modality and parameter
CREATE TABLE nabl_scope (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    modality    VARCHAR(30)  NOT NULL,
    parameter   VARCHAR(150) NOT NULL,
    range_text  VARCHAR(150),
    method      VARCHAR(200),
    remarks     VARCHAR(500),
    file_id     BIGINT REFERENCES stored_file (id),
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT nabl_scope_modality_valid CHECK (modality IN ('FIXED_RADIOGRAPHY', 'MOBILE_PORTABLE_RADIOGRAPHY', 'C_ARM',
        'CATH_LAB', 'MAMMOGRAPHY', 'IOPA', 'OPG', 'CBCT', 'BMD'))
);
CREATE UNIQUE INDEX nabl_scope_uq ON nabl_scope (modality, lower(parameter)) WHERE active;

-- CO-08: ULR = prefix + YY + location (0 lab / 1 site) + 7-digit running number, reset every year
CREATE TABLE ulr_sequence (
    year    INTEGER PRIMARY KEY,
    last_no INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT ulr_sequence_year_valid CHECK (year BETWEEN 2000 AND 2099),
    CONSTRAINT ulr_sequence_last_no_valid CHECK (last_no BETWEEN 0 AND 9999999)
);

CREATE TABLE ulr_register (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ulr                     CHAR(26)     NOT NULL UNIQUE,
    year                    INTEGER      NOT NULL,
    seq                     INTEGER      NOT NULL,
    location                CHAR(1)      NOT NULL,
    service_request_item_id BIGINT,
    issued_on               DATE         NOT NULL,
    issued_by               BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    status                  VARCHAR(10)  NOT NULL DEFAULT 'ISSUED',
    cancel_reason           VARCHAR(300),
    cancelled_by            BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    cancelled_at            TIMESTAMPTZ,
    CONSTRAINT ulr_register_year_seq_uq UNIQUE (year, seq),
    CONSTRAINT ulr_register_location_valid CHECK (location IN ('0', '1')),
    CONSTRAINT ulr_register_status_valid CHECK (status IN ('ISSUED', 'CANCELLED')),
    CONSTRAINT ulr_register_cancel_details CHECK ((status = 'CANCELLED') = (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL))
);
CREATE INDEX ulr_register_year_idx ON ulr_register (year DESC, seq DESC);
CREATE INDEX ulr_register_item_idx ON ulr_register (service_request_item_id);

-- A ULR can never be deleted, and once cancelled it stays cancelled
CREATE FUNCTION ulr_register_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ULR numbers can never be deleted';
    END IF;
    IF NEW.ulr <> OLD.ulr OR NEW.year <> OLD.year OR NEW.seq <> OLD.seq OR NEW.location <> OLD.location
        OR NEW.issued_on <> OLD.issued_on OR OLD.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'An issued ULR can only be cancelled once';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER ulr_register_no_change BEFORE UPDATE OR DELETE ON ulr_register
    FOR EACH ROW EXECUTE FUNCTION ulr_register_guard();

-- CO-09: authorised signatories
CREATE TABLE signatory (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          VARCHAR(120) NOT NULL,
    qualification VARCHAR(120),
    designation   VARCHAR(120),
    modalities    VARCHAR(400) NOT NULL,
    valid_from    DATE         NOT NULL,
    remarks       VARCHAR(500),
    file_id       BIGINT REFERENCES stored_file (id),
    active        BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Seed from BECQ's reports: tests, reviews and authorises every report
INSERT INTO signatory (name, qualification, designation, modalities, valid_from)
VALUES ('Mr. Johny P C', 'RS-QADXE', 'Technical Manager & Radiological Safety Officer',
        'FIXED_RADIOGRAPHY,MOBILE_PORTABLE_RADIOGRAPHY,C_ARM,CATH_LAB,MAMMOGRAPHY,IOPA,OPG,CBCT,BMD', DATE '2025-01-01');

-- CO-10: proficiency testing / inter-lab comparison. |z| <= 2 satisfactory, 2 < |z| < 3 questionable, |z| >= 3 unsatisfactory
CREATE TABLE pt_ilc (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scheme         VARCHAR(150) NOT NULL,
    round_no       VARCHAR(60),
    modality       VARCHAR(30),
    parameter      VARCHAR(150) NOT NULL,
    participated_on DATE        NOT NULL,
    z_score        NUMERIC(6, 2) NOT NULL,
    action_taken   VARCHAR(1000),
    remarks        VARCHAR(500),
    file_id        BIGINT REFERENCES stored_file (id),
    active         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by     BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by     BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- CO-11: measurement uncertainty per parameter
CREATE TABLE uncertainty (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    modality      VARCHAR(30),
    parameter     VARCHAR(150) NOT NULL,
    value_text    VARCHAR(60)  NOT NULL,
    unit          VARCHAR(30),
    coverage_k    NUMERIC(4, 2),
    evaluated_on  DATE         NOT NULL,
    remarks       VARCHAR(500),
    file_id       BIGINT REFERENCES stored_file (id),
    active        BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- CO-12: audits, and the non-conformities (with their CAPA) they raise
CREATE TABLE nabl_audit (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    audit_type  VARCHAR(20)  NOT NULL,
    audit_date  DATE         NOT NULL,
    auditor     VARCHAR(150) NOT NULL,
    scope_text  VARCHAR(500),
    remarks     VARCHAR(500),
    file_id     BIGINT REFERENCES stored_file (id),
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT nabl_audit_type_valid CHECK (audit_type IN ('INTERNAL', 'NABL', 'MANAGEMENT_REVIEW'))
);

CREATE TABLE nonconformity (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    audit_id          BIGINT       REFERENCES nabl_audit (id),
    clause            VARCHAR(30),
    description       VARCHAR(1000) NOT NULL,
    severity          VARCHAR(10)  NOT NULL,
    raised_on         DATE         NOT NULL,
    root_cause        VARCHAR(1000),
    corrective_action VARCHAR(1000),
    responsible       VARCHAR(120),
    target_date       DATE,
    status            VARCHAR(10)  NOT NULL DEFAULT 'OPEN',
    closed_on         DATE,
    file_id           BIGINT REFERENCES stored_file (id),
    active            BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by        BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by        BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT nonconformity_severity_valid CHECK (severity IN ('MAJOR', 'MINOR', 'OBSERVATION')),
    CONSTRAINT nonconformity_status_valid CHECK (status IN ('OPEN', 'CLOSED')),
    -- CAPA can't close without an action and a closing date
    CONSTRAINT nonconformity_close_details CHECK (status = 'OPEN'
        OR (corrective_action IS NOT NULL AND btrim(corrective_action) <> '' AND closed_on IS NOT NULL)),
    CONSTRAINT nonconformity_closed_on_matches CHECK ((status = 'CLOSED') = (closed_on IS NOT NULL))
);
CREATE INDEX nonconformity_audit_id_idx ON nonconformity (audit_id);
CREATE INDEX nonconformity_status_idx ON nonconformity (status);

-- CO-13: controlled documents (quality manual, SOPs, formats) with version and review date
CREATE TABLE controlled_document (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_no      VARCHAR(40)  NOT NULL,
    title       VARCHAR(200) NOT NULL,
    version     VARCHAR(20)  NOT NULL,
    issued_on   DATE         NOT NULL,
    review_due  DATE         NOT NULL,
    remarks     VARCHAR(500),
    file_id     BIGINT REFERENCES stored_file (id),
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by  BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT controlled_document_review_after_issue CHECK (review_due >= issued_on)
);
CREATE UNIQUE INDEX controlled_document_no_uq ON controlled_document (upper(doc_no)) WHERE active;
