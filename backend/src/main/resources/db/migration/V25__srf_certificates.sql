-- Each AERB certificate can also hold an SRF certificate file.
ALTER TABLE becq_authorisation ADD COLUMN srf_file_id BIGINT REFERENCES stored_file (id);

CREATE INDEX becq_authorisation_srf_file_id_idx ON becq_authorisation (srf_file_id);
