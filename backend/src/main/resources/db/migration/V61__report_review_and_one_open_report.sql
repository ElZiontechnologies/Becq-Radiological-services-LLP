-- The technical review, before and apart from the signature that issues the report. Cleared when the report is
-- returned or submitted again, so a changed report is reviewed afresh.
ALTER TABLE qa_report
    ADD COLUMN reviewed_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    ADD COLUMN reviewed_by_name VARCHAR(120),
    ADD COLUMN reviewed_at      TIMESTAMPTZ;

-- One open report per machine and visit. Second drafts made before this rule stay as they are for the office to
-- withdraw, so the rule covers the reports added after them.
DO $$
DECLARE
    last_duplicate BIGINT;
BEGIN
    SELECT coalesce(max(newest), 0) INTO last_duplicate FROM (
        SELECT max(id) AS newest FROM qa_report
        WHERE status IN ('DRAFT', 'SUBMITTED', 'RETURNED') AND amend_of IS NULL AND visit_id IS NOT NULL
        GROUP BY visit_id, equipment_id HAVING count(*) > 1) d;
    EXECUTE format('CREATE UNIQUE INDEX qa_report_one_open_idx ON qa_report (visit_id, equipment_id)
                    WHERE status IN (''DRAFT'', ''SUBMITTED'', ''RETURNED'') AND amend_of IS NULL AND id > %s', last_duplicate);
END
$$;
