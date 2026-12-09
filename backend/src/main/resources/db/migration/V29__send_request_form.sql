-- Send Request Form (SRF): the service request form BECQ fills and sends to a client for signature.
-- Its number (BRS/RN/NNNN) is its own series, separate from the hospital's ULR number.
CREATE TABLE srf (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    srf_no            VARCHAR(30)  NOT NULL,
    srf_date          DATE         NOT NULL,
    requester_name    VARCHAR(200) NOT NULL,
    requester_address VARCHAR(600) NOT NULL,
    site_name         VARCHAR(200) NOT NULL,
    site_address      VARCHAR(600) NOT NULL,
    emails            VARCHAR(600) NOT NULL,
    conformity_text   VARCHAR(1000),
    decision_rule     VARCHAR(1000),
    status            VARCHAR(12)  NOT NULL DEFAULT 'DRAFT',
    version           INT          NOT NULL DEFAULT 1,
    created_by        BIGINT       REFERENCES app_user (id),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT srf_status_valid CHECK (status IN ('DRAFT', 'SENT', 'VIEWED', 'SIGNED', 'REJECTED', 'EXPIRED', 'CANCELLED'))
);
CREATE UNIQUE INDEX srf_no_key ON srf (upper(srf_no));

CREATE TABLE srf_equipment (
    srf_id       BIGINT       NOT NULL REFERENCES srf (id),
    sort_order   INT          NOT NULL,
    type         VARCHAR(80)  NOT NULL,
    make         VARCHAR(120) NOT NULL,
    model        VARCHAR(120) NOT NULL,
    serial_no    VARCHAR(80)  NOT NULL,
    qa_frequency VARCHAR(40)  NOT NULL,
    remarks      VARCHAR(300) NOT NULL,
    PRIMARY KEY (srf_id, sort_order)
);

CREATE TABLE srf_capability (
    srf_id BIGINT       NOT NULL REFERENCES srf (id),
    item   VARCHAR(30)  NOT NULL,
    yes    BOOLEAN      NOT NULL,
    remark VARCHAR(120),
    PRIMARY KEY (srf_id, item)
);
