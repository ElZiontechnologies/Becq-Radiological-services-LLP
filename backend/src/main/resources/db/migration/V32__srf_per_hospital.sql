-- A Service Request for a saved hospital carries that hospital's one SRF number (client.srf_no), so a later form
-- for the same hospital repeats it.
ALTER TABLE srf ADD COLUMN client_id BIGINT REFERENCES client (id);
DROP INDEX srf_no_key;

CREATE INDEX srf_client_id_idx ON srf (client_id);
CREATE INDEX srf_srf_no_idx ON srf (upper(srf_no));
