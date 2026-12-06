-- QA test reports for every modality.
-- What the engineer types is kept as JSON (details + readings). Results are recalculated by the
-- application on every save; at issue they are frozen in `evaluation` together with the report
-- settings in force, so an issued report never changes.

-- Images printed on reports (NABL QR code, signature, seal). Never updated: a replacement is a new row,
-- so issued reports keep pointing at the image they were issued with.
CREATE TABLE report_image (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind         VARCHAR(10) NOT NULL,
    content_type VARCHAR(20) NOT NULL,
    data         BYTEA       NOT NULL,
    created_by   BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT report_image_kind_valid CHECK (kind IN ('QR', 'SIGNATURE', 'SEAL')),
    CONSTRAINT report_image_type_valid CHECK (content_type IN ('image/png', 'image/jpeg'))
);

-- Company details, numbering and fixed report text. Exactly one row.
CREATE TABLE report_settings (
    id                    SMALLINT PRIMARY KEY DEFAULT 1,
    company_name          VARCHAR(200) NOT NULL,
    company_tagline       VARCHAR(200) NOT NULL DEFAULT '',
    company_address       VARCHAR(500) NOT NULL DEFAULT '',
    company_phone         VARCHAR(80)  NOT NULL DEFAULT '',
    company_email         VARCHAR(200) NOT NULL DEFAULT '',
    company_website       VARCHAR(200) NOT NULL DEFAULT '',
    ulr_prefix            VARCHAR(40)  NOT NULL DEFAULT '',
    ulr_next              BIGINT       NOT NULL DEFAULT 1,
    ulr_digits            INTEGER      NOT NULL DEFAULT 8,
    qa_prefix             VARCHAR(20)  NOT NULL DEFAULT 'QA',
    qa_frequency_months   INTEGER      NOT NULL DEFAULT 24,
    test_standard         TEXT         NOT NULL,
    report_notes          TEXT         NOT NULL,
    signatory_name        VARCHAR(120) NOT NULL DEFAULT '',
    signatory_title       VARCHAR(60)  NOT NULL DEFAULT '',
    signatory_designation VARCHAR(160) NOT NULL DEFAULT '',
    qr_image_id           BIGINT REFERENCES report_image (id),
    signature_image_id    BIGINT REFERENCES report_image (id),
    seal_image_id         BIGINT REFERENCES report_image (id),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT report_settings_single_row CHECK (id = 1),
    CONSTRAINT report_settings_ulr_next_valid CHECK (ulr_next >= 1),
    CONSTRAINT report_settings_ulr_digits_valid CHECK (ulr_digits BETWEEN 1 AND 12),
    CONSTRAINT report_settings_frequency_valid CHECK (qa_frequency_months BETWEEN 1 AND 60),
    CONSTRAINT report_settings_qa_prefix_valid CHECK (qa_prefix ~ '^[A-Za-z0-9-]{1,20}$')
);

INSERT INTO report_settings (company_name, company_tagline, test_standard, signatory_designation, report_notes) VALUES (
    'BECQ Radiological Service Provider LLP',
    'AERB, Govt of India Authorized Service Provider',
    'Atomic Energy (Radiation Protection) Rules, Government of India - AERB/RF-MED/SC-3, 2016.',
    'Technical Manager & Radiological Safety Officer',
    E'The results relate only to the equipment tested.\n'
     'The report shall not be reproduced except in full without approval of the laboratory. No parts of the report shall be taken out of context.\n'
     'The results apply to the written manual as received with film.\n'
     'AERB Registered/Licensed X-ray producing machines should not be shifted/decommissioned without NOC from AERB.\n'
     'New equipment should not be installed before getting AERB procurement approval.\n'
     'Pass/Fail decision rule is based on the tolerance limits specified in the AERB guidelines for the quality assurance of radiological equipment.\n'
     'Disclaimer: This report includes customer-provided information, for which the laboratory disclaims responsibility regarding accuracy or validity.');

-- Running numbers, e.g. QA test numbers per year ('QA-26').
CREATE TABLE number_counter (
    name  VARCHAR(40) PRIMARY KEY,
    value BIGINT      NOT NULL
);

CREATE TABLE qa_report (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    qa_no              VARCHAR(40)  NOT NULL UNIQUE,
    modality           VARCHAR(10)  NOT NULL,
    status             VARCHAR(10)  NOT NULL DEFAULT 'DRAFT',
    details            JSONB        NOT NULL,
    readings           JSONB        NOT NULL,
    overall            VARCHAR(10)  NOT NULL,

    -- Copied out of `details` for the list, search and sorting
    customer_name      TEXT GENERATED ALWAYS AS (details ->> 'customerName') STORED,
    serial_no          TEXT GENERATED ALWAYS AS (details ->> 'serialNo') STORED,
    test_date          TEXT GENERATED ALWAYS AS (details ->> 'testDate') STORED,

    review_note        TEXT,
    amend_of           BIGINT REFERENCES qa_report (id),
    amend_reason       TEXT,

    -- Set when the report is authorised and issued
    ulr                VARCHAR(64),
    version            INTEGER,
    issued_on          DATE,
    evaluation         JSONB,
    issued_settings    JSONB,
    authorised_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    authorised_by_name VARCHAR(120),
    elora_uploaded_on  DATE,

    created_by         BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_by_name    VARCHAR(120) NOT NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    submitted_at       TIMESTAMPTZ,
    row_version        INTEGER      NOT NULL DEFAULT 0,

    CONSTRAINT qa_report_modality_valid CHECK (modality IN ('FIXED', 'MOBILE', 'CARM', 'CATH', 'MAMMO', 'IOPA', 'OPG', 'CBCT', 'BMD')),
    CONSTRAINT qa_report_status_valid   CHECK (status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'ISSUED', 'SUPERSEDED')),
    CONSTRAINT qa_report_overall_valid  CHECK (overall IN ('PASS', 'FAIL', 'INCOMPLETE')),
    CONSTRAINT qa_report_issued_complete CHECK (
        (status IN ('ISSUED', 'SUPERSEDED')) = (ulr IS NOT NULL AND version IS NOT NULL AND issued_on IS NOT NULL
                                                AND evaluation IS NOT NULL AND issued_settings IS NOT NULL)),
    CONSTRAINT qa_report_ulr_version_unique UNIQUE (ulr, version)
);

-- At most one amendment in progress per issued report
CREATE UNIQUE INDEX qa_report_open_amendment_idx ON qa_report (amend_of)
    WHERE status IN ('DRAFT', 'SUBMITTED', 'RETURNED');
CREATE INDEX qa_report_status_idx ON qa_report (status, updated_at DESC);
CREATE INDEX qa_report_customer_idx ON qa_report (lower(customer_name));
