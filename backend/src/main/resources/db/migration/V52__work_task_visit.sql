-- SC-24: the engineer's QA visit task, made from the Scheduler when an engineer is assigned. One task per visit.
ALTER TABLE work_task ADD COLUMN visit_id BIGINT UNIQUE REFERENCES visit (id);
