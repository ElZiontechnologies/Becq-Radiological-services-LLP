-- The client replies to the mailed SRF with the signed copy; the office then verifies it.
ALTER TABLE srf ADD COLUMN sent_to VARCHAR(600);
ALTER TABLE srf ADD COLUMN sent_at TIMESTAMPTZ;

ALTER TABLE srf DROP CONSTRAINT srf_status_valid;
ALTER TABLE srf ADD CONSTRAINT srf_status_valid
    CHECK (status IN ('DRAFT', 'SENT', 'VIEWED', 'RECEIVED', 'SIGNED', 'REJECTED', 'EXPIRED', 'CANCELLED'));

CREATE TABLE srf_reply_file (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    srf_id       BIGINT       NOT NULL REFERENCES srf (id) ON DELETE CASCADE,
    message_id   VARCHAR(500) NOT NULL,
    from_email   VARCHAR(200) NOT NULL,
    file_name    VARCHAR(200) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    content      BYTEA        NOT NULL,
    received_at  TIMESTAMPTZ  NOT NULL
);

CREATE INDEX srf_reply_file_srf_id_idx ON srf_reply_file (srf_id);
CREATE INDEX srf_reply_file_message_id_idx ON srf_reply_file (message_id);
