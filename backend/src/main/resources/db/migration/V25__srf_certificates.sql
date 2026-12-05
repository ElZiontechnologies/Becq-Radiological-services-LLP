-- SRF certificates are kept beside the AERB ones, in the same table.
ALTER TABLE becq_authorisation
    ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'AERB',
    ADD CONSTRAINT becq_authorisation_kind_valid CHECK (kind IN ('AERB', 'SRF'));

CREATE INDEX becq_authorisation_kind_idx ON becq_authorisation (kind, valid_until);
