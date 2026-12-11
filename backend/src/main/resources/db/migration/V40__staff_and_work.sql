-- Staff Management: who works for BECQ, the work given to them, and proof of completed work.

CREATE TABLE staff (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name              VARCHAR(120) NOT NULL,
    designation       VARCHAR(120) NOT NULL DEFAULT '',
    category          VARCHAR(30)  NOT NULL DEFAULT 'QA_ENGINEER',
    qualification     VARCHAR(160) NOT NULL DEFAULT '',
    phone             VARCHAR(40)  NOT NULL DEFAULT '',
    email             VARCHAR(120) NOT NULL DEFAULT '',
    joined_on         DATE,
    active            BOOLEAN      NOT NULL DEFAULT TRUE,
    rso_certificate   VARCHAR(60)  NOT NULL DEFAULT '',
    rso_valid_until   DATE,
    tld_badge         VARCHAR(60)  NOT NULL DEFAULT '',
    tld_next_exchange DATE,
    -- The staff member's sign-in, when they have one. "My work" is found through it.
    user_id           BIGINT UNIQUE REFERENCES app_user (id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT staff_category_known CHECK (category IN ('QA_ENGINEER', 'TECHNICAL_MANAGER', 'RSO', 'QUALITY_MANAGER',
        'ACCOUNTS', 'ADMIN', 'OTHER'))
);

-- Work given to a staff member. Done only with a photo, stored in stored_file.
CREATE TABLE work_task (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title               VARCHAR(200)  NOT NULL,
    type                VARCHAR(30)   NOT NULL DEFAULT 'OTHER',
    priority            VARCHAR(10)   NOT NULL DEFAULT 'NORMAL',
    client_id           BIGINT        REFERENCES client (id) ON DELETE SET NULL,
    request_id          BIGINT        REFERENCES service_request (id) ON DELETE SET NULL,
    assignee_id         BIGINT        NOT NULL REFERENCES staff (id),
    due_date            DATE,
    status              VARCHAR(12)   NOT NULL DEFAULT 'OPEN',
    notes               VARCHAR(2000) NOT NULL DEFAULT '',
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    completion_photo_id BIGINT        REFERENCES stored_file (id),
    -- When the phone says the photo was taken; completed_at is the server's own time.
    photo_taken_at      TIMESTAMPTZ,
    completion_note     VARCHAR(1000) NOT NULL DEFAULT '',
    created_by          BIGINT        REFERENCES app_user (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT work_task_type_known CHECK (type IN ('QA_VISIT', 'RETEST', 'REPORT', 'ELORA_UPLOAD', 'CALIBRATION',
        'CLIENT_FOLLOW_UP', 'OTHER')),
    CONSTRAINT work_task_priority_known CHECK (priority IN ('NORMAL', 'HIGH', 'URGENT')),
    CONSTRAINT work_task_status_known CHECK (status IN ('OPEN', 'IN_PROGRESS', 'DONE')),
    CONSTRAINT work_task_done_has_proof CHECK ((status = 'DONE') = (completed_at IS NOT NULL AND completion_photo_id IS NOT NULL))
);

CREATE INDEX work_task_assignee_idx ON work_task (assignee_id, status);
CREATE INDEX work_task_completed_idx ON work_task (completed_at DESC) WHERE status = 'DONE';
