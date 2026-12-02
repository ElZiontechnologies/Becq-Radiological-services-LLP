-- Counters for client codes and request numbers. {YY} is replaced by the two-digit year.
CREATE TABLE number_series (
    series      VARCHAR(20) PRIMARY KEY,
    prefix      VARCHAR(30) NOT NULL,
    next_number BIGINT      NOT NULL DEFAULT 1,
    digits      INTEGER     NOT NULL DEFAULT 4,
    CONSTRAINT number_series_next_valid CHECK (next_number >= 1),
    CONSTRAINT number_series_digits_valid CHECK (digits BETWEEN 1 AND 10)
);

INSERT INTO number_series (series, prefix, next_number, digits) VALUES
    ('CLIENT', 'CL-', 1, 4),
    ('REQUEST', 'BRS/{YY}/RN/', 1, 4);

-- Company-wide values. The Settings module edits these; the CRM modules only read them.
CREATE TABLE app_setting (
    key        VARCHAR(60)  PRIMARY KEY,
    value      VARCHAR(300) NOT NULL,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO app_setting (key, value) VALUES
    ('qa_frequency_months', '24'),
    ('due_soon_days', '60'),
    ('company_state_code', '33');

-- Hospitals, scan centres, dental clinics and labs BECQ works for
CREATE TABLE client (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_code          VARCHAR(20)  NOT NULL UNIQUE,
    name                 VARCHAR(150) NOT NULL,
    name_norm            VARCHAR(150) NOT NULL,
    type                 VARCHAR(20)  NOT NULL,
    phone                VARCHAR(20),
    email                VARCHAR(150),
    address              VARCHAR(500),
    city                 VARCHAR(80)  NOT NULL,
    district             VARCHAR(80),
    state                VARCHAR(60)  NOT NULL,
    state_code           CHAR(2)      NOT NULL,
    pin                  CHAR(6),
    gstin                CHAR(15),
    elora_institute_id   VARCHAR(40),
    rso_name             VARCHAR(120),
    rso_approval_no      VARCHAR(60),
    nabh_status          VARCHAR(20)  NOT NULL DEFAULT 'NOT_ACCREDITED',
    nabh_no              VARCHAR(60),
    nabh_valid_until     DATE,
    nabh_next_assessment DATE,
    active               BOOLEAN      NOT NULL DEFAULT TRUE,
    inactive_reason      VARCHAR(300),
    created_by           BIGINT REFERENCES app_user (id),
    updated_by           BIGINT REFERENCES app_user (id),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT client_name_length CHECK (char_length(name) BETWEEN 3 AND 150),
    CONSTRAINT client_type_valid CHECK (type IN ('HOSPITAL', 'DIAGNOSTIC_CENTRE', 'DENTAL_CLINIC', 'LAB', 'OTHER')),
    CONSTRAINT client_city_present CHECK (btrim(city) <> ''),
    CONSTRAINT client_state_code_format CHECK (state_code ~ '^[0-9]{2}$'),
    CONSTRAINT client_pin_format CHECK (pin ~ '^[1-9][0-9]{5}$'),
    CONSTRAINT client_gstin_format CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
    CONSTRAINT client_gstin_matches_state CHECK (gstin IS NULL OR substr(gstin, 1, 2) = state_code),
    CONSTRAINT client_nabh_status_valid CHECK (nabh_status IN ('NOT_ACCREDITED', 'ACCREDITED', 'APPLIED')),
    CONSTRAINT client_nabh_details_present CHECK (nabh_status <> 'ACCREDITED'
        OR (nabh_no IS NOT NULL AND nabh_valid_until IS NOT NULL)),
    CONSTRAINT client_inactive_reason_present CHECK (active OR char_length(inactive_reason) >= 5 AND inactive_reason IS NOT NULL)
);

CREATE UNIQUE INDEX client_name_gstin_uq ON client (name_norm, gstin) WHERE gstin IS NOT NULL;
CREATE UNIQUE INDEX client_name_city_uq ON client (name_norm, lower(city)) WHERE gstin IS NULL;
CREATE INDEX client_name_norm_idx ON client (name_norm);
CREATE INDEX client_type_idx ON client (type);
CREATE INDEX client_city_idx ON client (lower(city));
CREATE INDEX client_active_idx ON client (active);
CREATE INDEX client_gstin_idx ON client (gstin);
CREATE INDEX client_elora_idx ON client (elora_institute_id);
CREATE INDEX client_created_by_idx ON client (created_by);
CREATE INDEX client_updated_by_idx ON client (updated_by);

CREATE TABLE client_contact (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id   BIGINT       NOT NULL REFERENCES client (id),
    name        VARCHAR(120) NOT NULL,
    designation VARCHAR(80),
    phone       VARCHAR(20),
    email       VARCHAR(150),
    is_primary  BOOLEAN      NOT NULL DEFAULT FALSE
);

CREATE INDEX client_contact_client_id_idx ON client_contact (client_id);
CREATE UNIQUE INDEX client_contact_primary_uq ON client_contact (client_id) WHERE is_primary;

CREATE TABLE client_site (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT       NOT NULL REFERENCES client (id),
    name      VARCHAR(120) NOT NULL,
    address   VARCHAR(500),
    -- Lets equipment prove that its site belongs to its client
    CONSTRAINT client_site_id_client_uq UNIQUE (id, client_id)
);

CREATE INDEX client_site_client_id_idx ON client_site (client_id);

CREATE TABLE client_document (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id    BIGINT       NOT NULL REFERENCES client (id),
    doc_type     VARCHAR(20)  NOT NULL,
    title        VARCHAR(150) NOT NULL,
    link_or_file VARCHAR(500) NOT NULL,
    doc_date     DATE,
    CONSTRAINT client_document_type_valid CHECK (doc_type IN ('AERB', 'NABH', 'GST', 'AGREEMENT', 'OTHER'))
);

CREATE INDEX client_document_client_id_idx ON client_document (client_id);

-- X-ray machines
CREATE TABLE equipment (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id           BIGINT      NOT NULL REFERENCES client (id),
    site_id             BIGINT,
    modality            VARCHAR(30) NOT NULL,
    make                VARCHAR(80),
    model               VARCHAR(80),
    serial_no           VARCHAR(60) NOT NULL,
    serial_norm         VARCHAR(60) NOT NULL,
    aerb_equipment_id   VARCHAR(60),
    aerb_status         VARCHAR(20) NOT NULL DEFAULT 'NOT_YET_APPLIED',
    licence_reg_no      VARCHAR(60),
    tube_serial         VARCHAR(60),
    max_kvp             NUMERIC(7, 2),
    max_ma              NUMERIC(7, 2),
    max_mas             NUMERIC(7, 2),
    rated_continuous_ma NUMERIC(7, 2),
    room                VARCHAR(80),
    installation_date   DATE,
    last_qa_date        DATE,
    qa_frequency_months INTEGER     NOT NULL DEFAULT 24,
    next_due_date       DATE,
    status              VARCHAR(20) NOT NULL DEFAULT 'IN_SERVICE',
    created_by          BIGINT REFERENCES app_user (id),
    updated_by          BIGINT REFERENCES app_user (id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT equipment_site_of_client_fk FOREIGN KEY (site_id, client_id) REFERENCES client_site (id, client_id),
    CONSTRAINT equipment_modality_valid CHECK (modality IN ('FIXED_RADIOGRAPHY', 'MOBILE_PORTABLE_RADIOGRAPHY', 'C_ARM',
        'CATH_LAB', 'MAMMOGRAPHY', 'IOPA', 'OPG', 'CBCT', 'BMD')),
    CONSTRAINT equipment_serial_present CHECK (serial_norm <> ''),
    CONSTRAINT equipment_aerb_status_valid CHECK (aerb_status IN ('REGISTRATION', 'LICENCE', 'APPLIED', 'NOT_YET_APPLIED')),
    CONSTRAINT equipment_licence_present CHECK (aerb_status NOT IN ('REGISTRATION', 'LICENCE') OR licence_reg_no IS NOT NULL),
    CONSTRAINT equipment_frequency_valid CHECK (qa_frequency_months BETWEEN 1 AND 60),
    CONSTRAINT equipment_due_follows_qa CHECK (next_due_date IS NOT DISTINCT FROM
        (last_qa_date + make_interval(months => qa_frequency_months) - INTERVAL '1 day')::date),
    CONSTRAINT equipment_status_valid CHECK (status IN ('IN_SERVICE', 'UNDER_REPAIR', 'DECOMMISSIONED')),
    CONSTRAINT equipment_ratings_positive CHECK (max_kvp > 0 AND max_ma > 0 AND max_mas > 0 AND rated_continuous_ma > 0),
    CONSTRAINT equipment_serial_modality_uq UNIQUE (serial_norm, modality)
);

CREATE INDEX equipment_client_id_idx ON equipment (client_id);
CREATE INDEX equipment_site_id_idx ON equipment (site_id);
CREATE INDEX equipment_modality_idx ON equipment (modality);
CREATE INDEX equipment_status_idx ON equipment (status);
CREATE INDEX equipment_aerb_id_idx ON equipment (aerb_equipment_id);
CREATE INDEX equipment_next_due_idx ON equipment (next_due_date) WHERE status <> 'DECOMMISSIONED';
CREATE INDEX equipment_created_by_idx ON equipment (created_by);
CREATE INDEX equipment_updated_by_idx ON equipment (updated_by);

-- Who changed what in the CRM modules
CREATE TABLE crm_audit (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    action     VARCHAR(30) NOT NULL,
    entity     VARCHAR(30) NOT NULL,
    entity_id  BIGINT      NOT NULL,
    details    JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX crm_audit_entity_idx ON crm_audit (entity, entity_id, created_at DESC);
CREATE INDEX crm_audit_user_id_idx ON crm_audit (user_id);
