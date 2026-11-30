-- CO-01: BECQ's own AERB authorisations (e.g. as a QA service agency), with number, validity and the certificate file.
CREATE TABLE becq_authorisation (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    authorisation_type VARCHAR(100) NOT NULL,
    authorisation_no   VARCHAR(60)  NOT NULL,
    valid_from         DATE         NOT NULL,
    valid_until        DATE         NOT NULL,
    file_id            BIGINT REFERENCES stored_file (id),
    remarks            VARCHAR(500),
    active             BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by         BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    updated_by         BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT becq_authorisation_type_present CHECK (btrim(authorisation_type) <> ''),
    CONSTRAINT becq_authorisation_no_present CHECK (btrim(authorisation_no) <> ''),
    CONSTRAINT becq_authorisation_dates_valid CHECK (valid_until >= valid_from)
);

CREATE UNIQUE INDEX becq_authorisation_no_uq ON becq_authorisation (upper(authorisation_no)) WHERE active;
CREATE INDEX becq_authorisation_valid_until_idx ON becq_authorisation (valid_until) WHERE active;
CREATE INDEX becq_authorisation_file_id_idx ON becq_authorisation (file_id);
