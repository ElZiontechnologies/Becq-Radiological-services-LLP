-- The ULR register (one row per machine on a request) shows each report's QA test date, result and the
-- recalibration (next QA) date that test set. The QA & Reports module fills them through QaReportHook when a report
-- is issued. They stay as issued even if a newer test later moves the machine's due date.
ALTER TABLE service_request_item
    ADD COLUMN test_date     DATE,
    ADD COLUMN qa_result     VARCHAR(4),
    ADD COLUMN next_due_date DATE,
    ADD CONSTRAINT service_request_item_qa_result_valid CHECK (qa_result IN ('PASS', 'FAIL')),
    ADD CONSTRAINT service_request_item_qa_dates_issued CHECK (item_status = 'REPORT_ISSUED'
        OR (test_date IS NULL AND qa_result IS NULL AND next_due_date IS NULL));
