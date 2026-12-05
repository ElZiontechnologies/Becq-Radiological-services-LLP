-- Field visits. The Scheduler owns the date and the engineer; the Service module owns the request and its status.
CREATE TABLE visit (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id     BIGINT      NOT NULL UNIQUE REFERENCES service_request (id),
    visit_date     DATE        NOT NULL,
    -- The engineer's login. NULL means "to be assigned".
    engineer_id    BIGINT REFERENCES app_user (id),
    -- The visit task in Staff Management, once that module is connected
    staff_task_ref VARCHAR(60),
    version        INTEGER     NOT NULL DEFAULT 1,
    created_by     BIGINT REFERENCES app_user (id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX visit_date_idx ON visit (visit_date);
CREATE INDEX visit_engineer_date_idx ON visit (engineer_id, visit_date);
CREATE INDEX visit_created_by_idx ON visit (created_by);

-- Every booking and change, with what it was before
CREATE TABLE visit_history (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    visit_id        BIGINT       NOT NULL REFERENCES visit (id),
    action          VARCHAR(20)  NOT NULL,
    old_date        DATE,
    new_date        DATE         NOT NULL,
    old_engineer    VARCHAR(120),
    new_engineer    VARCHAR(120),
    reason          VARCHAR(500),
    warnings        VARCHAR(1000),
    changed_by      BIGINT REFERENCES app_user (id) ON DELETE SET NULL,
    changed_by_name VARCHAR(120) NOT NULL,
    changed_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT visit_history_action_valid CHECK (action IN ('SCHEDULED', 'RESCHEDULED', 'REASSIGNED'))
);

CREATE INDEX visit_history_visit_idx ON visit_history (visit_id, id DESC);
CREATE INDEX visit_history_changed_by_idx ON visit_history (changed_by);
