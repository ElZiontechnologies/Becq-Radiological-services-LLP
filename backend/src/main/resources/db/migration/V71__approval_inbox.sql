-- Admin approval inbox: every suggested change to client data waits here until an administrator decides.
--   kind      what is asked: CATEGORY (move a client to the Type its name suggests), NEW_CATEGORY (make a Type that
--             does not exist yet), DUPLICATE and NEW_CLIENT (rows from an import)
--   subject   what it is about ('client:12', 'category:3'); one open question per kind and subject
--   group_key cards that can be approved together ('CATEGORY:HOSPITAL')
--   payload   what the card shows and what approving does; result: what was done, so it can be undone
CREATE TABLE approval (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind       VARCHAR(20)  NOT NULL CHECK (kind IN ('CATEGORY', 'NEW_CATEGORY', 'DUPLICATE', 'NEW_CLIENT')),
    subject    VARCHAR(120) NOT NULL,
    group_key  VARCHAR(120),
    payload    JSONB        NOT NULL,
    reasons    JSONB        NOT NULL DEFAULT '[]',
    source     VARCHAR(200),
    status     VARCHAR(10)  NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    decision   VARCHAR(40),
    result     JSONB,
    created_by BIGINT REFERENCES app_user (id),
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    decided_by BIGINT REFERENCES app_user (id),
    decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX approval_one_open ON approval (kind, subject) WHERE status = 'PENDING';
CREATE INDEX approval_status ON approval (status, kind, id);
