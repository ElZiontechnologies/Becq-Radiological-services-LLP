-- The Scheduler visit a QA test is done on. A test is started only from a visit booked for its machine, by the
-- engineer the visit is assigned to; an amendment and the tests started before this have none.
ALTER TABLE qa_report ADD COLUMN visit_id BIGINT REFERENCES visit (id);

CREATE INDEX qa_report_visit_idx ON qa_report (visit_id);
