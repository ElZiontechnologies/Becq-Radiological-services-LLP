-- A reply is matched to the very mail it answers; one the office turns down is kept, marked, so it is not taken again.
ALTER TABLE srf ADD COLUMN sent_message_id VARCHAR(255);
ALTER TABLE srf_reply_file ADD COLUMN rejected BOOLEAN NOT NULL DEFAULT FALSE;
