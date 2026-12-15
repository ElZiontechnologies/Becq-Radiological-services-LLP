-- SRF approval as the PRD has it: Draft -> Sent -> Signed received -> Under review -> Approved / Returned / Cancelled.
-- Approving the signed copy is what creates the pending work (one service request, one line per machine).
ALTER TABLE srf DROP CONSTRAINT srf_status_valid;
UPDATE srf SET status = 'APPROVED' WHERE status = 'SIGNED';
ALTER TABLE srf ADD CONSTRAINT srf_status_valid
    CHECK (status IN ('DRAFT', 'SENT', 'RECEIVED', 'UNDER_REVIEW', 'APPROVED', 'RETURNED', 'CANCELLED',
                      'VIEWED', 'REJECTED', 'EXPIRED'));

-- The revision counts changes to what the form says (version also counts status changes).
ALTER TABLE srf ADD COLUMN revision INT NOT NULL DEFAULT 1;
ALTER TABLE srf ADD COLUMN return_reason VARCHAR(500);
ALTER TABLE srf ADD COLUMN reviewed_by BIGINT REFERENCES app_user (id);
ALTER TABLE srf ADD COLUMN reviewed_at TIMESTAMPTZ;
ALTER TABLE srf ADD COLUMN approved_by BIGINT REFERENCES app_user (id);
ALTER TABLE srf ADD COLUMN approved_at TIMESTAMPTZ;
-- The service request its approval created; one approval makes one request.
ALTER TABLE srf ADD COLUMN request_id BIGINT REFERENCES service_request (id);
CREATE UNIQUE INDEX srf_request_id_key ON srf (request_id) WHERE request_id IS NOT NULL;

-- Every mail of the form, with the revision it carried, so a reply is tied to the revision it answers.
CREATE TABLE srf_mailing (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    srf_id     BIGINT       NOT NULL REFERENCES srf (id) ON DELETE CASCADE,
    message_id VARCHAR(500),
    revision   INT          NOT NULL,
    sent_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX srf_mailing_srf_id_idx ON srf_mailing (srf_id);

-- The form revision a signed copy answers; uploaded_by is set when the office uploaded it by hand.
ALTER TABLE srf_reply_file ADD COLUMN revision INT;
ALTER TABLE srf_reply_file ADD COLUMN uploaded_by BIGINT REFERENCES app_user (id);
-- Files already received answer the form as it stands now.
UPDATE srf_reply_file SET revision = 1;
