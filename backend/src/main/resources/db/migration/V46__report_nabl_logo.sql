-- The NABL accreditation mark printed at the right of the report letterhead, uploaded in Report settings.
ALTER TABLE report_image DROP CONSTRAINT report_image_kind_valid;
ALTER TABLE report_image ADD CONSTRAINT report_image_kind_valid CHECK (kind IN ('QR', 'SIGNATURE', 'SEAL', 'NABL'));
ALTER TABLE report_settings ADD COLUMN nabl_image_id BIGINT REFERENCES report_image (id);
