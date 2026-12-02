-- Uploaded files are kept in PostgreSQL instead of S3, so backups cover them and no bucket is needed.
-- Files uploaded before this change were in the local S3 test container only; they have no content and must be uploaded again.
ALTER TABLE stored_file DROP COLUMN s3_key;
ALTER TABLE stored_file ADD COLUMN content BYTEA;
ALTER TABLE stored_file ADD CONSTRAINT stored_file_content_present CHECK (content IS NOT NULL) NOT VALID;
