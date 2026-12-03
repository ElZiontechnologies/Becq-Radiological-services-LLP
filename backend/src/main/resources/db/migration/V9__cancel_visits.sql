-- A booked visit can be cancelled from the Scheduler. It stays in the history with its reason, and the request can be
-- booked again, so a request has at most one visit that is not cancelled.
ALTER TABLE visit
    ADD COLUMN cancelled_at  TIMESTAMPTZ,
    ADD COLUMN cancel_reason VARCHAR(500),
    ADD COLUMN cancelled_by  BIGINT REFERENCES app_user (id),
    ADD CONSTRAINT visit_cancel_has_reason CHECK (cancelled_at IS NULL OR cancel_reason IS NOT NULL);

ALTER TABLE visit DROP CONSTRAINT visit_request_id_key;
CREATE UNIQUE INDEX visit_one_open_per_request ON visit (request_id) WHERE cancelled_at IS NULL;
CREATE INDEX visit_request_idx ON visit (request_id);
CREATE INDEX visit_cancelled_by_idx ON visit (cancelled_by);

ALTER TABLE visit_history DROP CONSTRAINT visit_history_action_valid;
ALTER TABLE visit_history ADD CONSTRAINT visit_history_action_valid
    CHECK (action IN ('SCHEDULED', 'RESCHEDULED', 'REASSIGNED', 'CANCELLED'));
