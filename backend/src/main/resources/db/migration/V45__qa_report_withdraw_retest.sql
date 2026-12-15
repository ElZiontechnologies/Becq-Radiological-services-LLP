-- A numbered QA report is never deleted: one that will not be issued is withdrawn, with a reason, and keeps its number.
ALTER TABLE qa_report DROP CONSTRAINT qa_report_status_valid;
ALTER TABLE qa_report ADD CONSTRAINT qa_report_status_valid
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'ISSUED', 'SUPERSEDED', 'WITHDRAWN'));

ALTER TABLE qa_report
    ADD COLUMN withdrawn_reason  TEXT,
    ADD COLUMN withdrawn_at      TIMESTAMPTZ,
    ADD COLUMN withdrawn_by_name VARCHAR(120),
    -- Who submitted it for review: the tester, who may not also authorise it.
    ADD COLUMN submitted_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    -- A retest: the issued report of the same machine that failed.
    ADD COLUMN retest_of         BIGINT REFERENCES qa_report (id),
    ADD CONSTRAINT qa_report_withdrawn_complete CHECK ((status = 'WITHDRAWN') = (withdrawn_reason IS NOT NULL));

CREATE INDEX qa_report_retest_idx ON qa_report (retest_of) WHERE retest_of IS NOT NULL;
