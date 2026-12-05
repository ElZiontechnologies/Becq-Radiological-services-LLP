-- "Did you mean ...?" on client names. pg_trgm is a trusted extension: the database owner may create it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX client_name_trgm_idx ON client USING gin (name_norm gin_trgm_ops);

-- India Post PIN codes, loaded separately. One PIN can have several post offices.
CREATE TABLE pin_code (
    pin      CHAR(6)      NOT NULL,
    office   VARCHAR(120) NOT NULL,
    district VARCHAR(80)  NOT NULL,
    state    VARCHAR(60)  NOT NULL,
    PRIMARY KEY (pin, office),
    CONSTRAINT pin_code_format CHECK (pin ~ '^[1-9][0-9]{5}$')
);

CREATE TABLE equipment_tube_history (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    equipment_id    BIGINT NOT NULL REFERENCES equipment (id),
    old_tube_serial VARCHAR(60),
    new_tube_serial VARCHAR(60),
    changed_on      DATE   NOT NULL,
    changed_by      BIGINT REFERENCES app_user (id)
);

CREATE INDEX equipment_tube_history_equipment_id_idx ON equipment_tube_history (equipment_id);
CREATE INDEX equipment_tube_history_changed_by_idx ON equipment_tube_history (changed_by);

ALTER TABLE equipment
    ADD COLUMN decommissioned_on DATE,
    ADD COLUMN decommission_reason VARCHAR(300),
    ADD CONSTRAINT equipment_decommission_details CHECK (
        (status = 'DECOMMISSIONED' AND decommissioned_on IS NOT NULL
            AND decommission_reason IS NOT NULL AND char_length(decommission_reason) >= 5)
        OR (status <> 'DECOMMISSIONED' AND decommissioned_on IS NULL AND decommission_reason IS NULL));

CREATE TABLE service_request_note (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id  BIGINT        NOT NULL REFERENCES service_request (id),
    user_id     BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    author_name VARCHAR(120)  NOT NULL,
    body        VARCHAR(2000) NOT NULL,
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT service_request_note_body_present CHECK (btrim(body) <> '')
);

CREATE INDEX service_request_note_request_id_idx ON service_request_note (request_id);
CREATE INDEX service_request_note_user_id_idx ON service_request_note (user_id);
