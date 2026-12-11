-- An AERB certificate can now be for one machine of a hospital: the office picks the hospital, the machine type and
-- the machine, and the certificate is filed against that machine's open (not expired) ULR. The ULR number becomes
-- the certificate number; the hospital's SRF number and the ULR are kept as they were when the certificate was saved.
-- Certificates saved before this stay as they are, with these columns empty. Removing a hospital, a machine or a
-- request item never removes a certificate: the link is only cleared.
ALTER TABLE becq_authorisation
    ADD COLUMN client_id       BIGINT REFERENCES client (id) ON DELETE SET NULL,
    ADD COLUMN equipment_id    BIGINT REFERENCES equipment (id) ON DELETE SET NULL,
    ADD COLUMN request_item_id BIGINT REFERENCES service_request_item (id) ON DELETE SET NULL,
    ADD COLUMN srf_no          VARCHAR(30),
    ADD COLUMN ulr_no          VARCHAR(60);

CREATE INDEX becq_authorisation_client_id_idx ON becq_authorisation (client_id);
CREATE INDEX becq_authorisation_equipment_id_idx ON becq_authorisation (equipment_id);
-- One certificate per ULR.
CREATE UNIQUE INDEX becq_authorisation_request_item_uq ON becq_authorisation (request_item_id) WHERE request_item_id IS NOT NULL;
