-- Work can be sent back after completion (wrong or unclear photo). Each step is kept, with the photo it had, so a
-- reopened task never loses its earlier proof.

ALTER TABLE work_task
    ADD COLUMN reopen_reason VARCHAR(500) NOT NULL DEFAULT '',
    ADD COLUMN reopen_count  INTEGER      NOT NULL DEFAULT 0;

CREATE TABLE work_task_event (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id    BIGINT       NOT NULL REFERENCES work_task (id) ON DELETE CASCADE,
    kind       VARCHAR(12)  NOT NULL,
    note       VARCHAR(1000) NOT NULL DEFAULT '',
    photo_id   BIGINT       REFERENCES stored_file (id),
    photo_taken_at TIMESTAMPTZ,
    user_id    BIGINT       REFERENCES app_user (id) ON DELETE SET NULL,
    user_name  VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT work_task_event_kind_known CHECK (kind IN ('ASSIGNED', 'STARTED', 'COMPLETED', 'REOPENED')),
    CONSTRAINT work_task_event_reopen_has_reason CHECK (kind <> 'REOPENED' OR note <> '')
);

CREATE INDEX work_task_event_task_idx ON work_task_event (task_id, created_at);
