-- CO-14: BECQ's test instruments
CREATE TABLE instrument (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    instrument_type VARCHAR(80)  NOT NULL,
    make            VARCHAR(80)  NOT NULL,
    model           VARCHAR(80),
    serial_no       VARCHAR(60)  NOT NULL,
    range_text      VARCHAR(150),
    remarks         VARCHAR(500),
    active          BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT instrument_name_present CHECK (btrim(name) <> ''),
    CONSTRAINT instrument_serial_present CHECK (btrim(serial_no) <> '')
);
CREATE UNIQUE INDEX instrument_serial_uq ON instrument (upper(serial_no), upper(make));

-- CO-14 / CO-15: every calibration is kept, so a test done last year can still be checked
CREATE TABLE instrument_calibration (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    instrument_id  BIGINT       NOT NULL REFERENCES instrument (id),
    lab            VARCHAR(150),
    certificate_no VARCHAR(60),
    calibrated_on  DATE         NOT NULL,
    valid_until    DATE         NOT NULL,
    file_id        BIGINT REFERENCES stored_file (id),
    active         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by     BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT instrument_calibration_dates CHECK (valid_until >= calibrated_on)
);
CREATE INDEX instrument_calibration_instrument_idx ON instrument_calibration (instrument_id, valid_until DESC);

-- CO-16: checks between calibrations
CREATE TABLE intermediate_check (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    instrument_id BIGINT       NOT NULL REFERENCES instrument (id),
    checked_on    DATE         NOT NULL,
    checked_by    VARCHAR(120) NOT NULL,
    result        VARCHAR(4)   NOT NULL,
    remarks       VARCHAR(500),
    file_id       BIGINT REFERENCES stored_file (id),
    created_by    BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT intermediate_check_result_valid CHECK (result IN ('PASS', 'FAIL'))
);
CREATE INDEX intermediate_check_instrument_idx ON intermediate_check (instrument_id, checked_on DESC);

-- CO-17: which QA tests used which instrument. Filled by QA & Reports.
CREATE TABLE instrument_usage (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    instrument_id           BIGINT      NOT NULL REFERENCES instrument (id),
    service_request_item_id BIGINT      NOT NULL REFERENCES service_request_item (id),
    test_date               DATE        NOT NULL,
    created_by              BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT instrument_usage_uq UNIQUE (instrument_id, service_request_item_id)
);
CREATE INDEX instrument_usage_item_idx ON instrument_usage (service_request_item_id);

-- The two instruments on BECQ's reports. Calibration lab and certificate number are not printed there.
WITH i AS (
    INSERT INTO instrument (name, instrument_type, make, model, serial_no)
    VALUES ('Multifunction Meter - Piranha 657', 'Multifunction meter', 'RTI, Sweden', 'Piranha 657', 'CB2-13060093'),
           ('Solidose Probe', 'Probe', 'RTI, Sweden', NULL, '1310226')
    RETURNING id
)
INSERT INTO instrument_calibration (instrument_id, calibrated_on, valid_until)
SELECT id, DATE '2025-06-21', DATE '2027-06-20' FROM i;
