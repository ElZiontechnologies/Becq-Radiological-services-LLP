-- The AERB document carries a certificate number, not an "authorisation number"
ALTER TABLE becq_authorisation RENAME COLUMN authorisation_no TO certificate_no;
ALTER TABLE becq_authorisation RENAME CONSTRAINT becq_authorisation_no_present TO becq_authorisation_certificate_no_present;
ALTER INDEX becq_authorisation_no_uq RENAME TO becq_authorisation_certificate_no_uq;
