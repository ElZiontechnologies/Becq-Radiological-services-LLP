-- Work a client has asked for. visit_date and visit_engineer are set only by the Scheduler hook.
CREATE TABLE service_request (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_no     VARCHAR(30) NOT NULL UNIQUE,
    request_date   DATE        NOT NULL,
    client_id      BIGINT      NOT NULL REFERENCES client (id),
    priority       VARCHAR(10) NOT NULL DEFAULT 'NORMAL',
    notes          VARCHAR(2000),
    status         VARCHAR(20) NOT NULL DEFAULT 'NEW',
    cancel_reason  VARCHAR(500),
    visit_date     DATE,
    visit_engineer VARCHAR(120),
    completed_at   TIMESTAMPTZ,
    created_by     BIGINT REFERENCES app_user (id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT service_request_priority_valid CHECK (priority IN ('NORMAL', 'URGENT')),
    CONSTRAINT service_request_status_valid CHECK (status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT service_request_cancel_reason_present CHECK (status <> 'CANCELLED'
        OR (cancel_reason IS NOT NULL AND char_length(cancel_reason) >= 10)),
    CONSTRAINT service_request_visit_present CHECK (status <> 'SCHEDULED' OR visit_date IS NOT NULL),
    CONSTRAINT service_request_completed_at_matches CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);

CREATE INDEX service_request_client_id_idx ON service_request (client_id);
CREATE INDEX service_request_status_idx ON service_request (status);
CREATE INDEX service_request_date_idx ON service_request (request_date DESC);
CREATE INDEX service_request_visit_date_idx ON service_request (visit_date);
CREATE INDEX service_request_completed_at_idx ON service_request (completed_at);
CREATE INDEX service_request_created_by_idx ON service_request (created_by);

CREATE TABLE service_request_item (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id        BIGINT      NOT NULL REFERENCES service_request (id),
    equipment_id      BIGINT      NOT NULL REFERENCES equipment (id),
    service_type      VARCHAR(20) NOT NULL,
    item_status       VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    not_tested_reason VARCHAR(500),
    ulr_no            VARCHAR(60),
    report_date       DATE,
    CONSTRAINT service_request_item_type_valid CHECK (service_type IN ('QA_TEST', 'RADIATION_SURVEY', 'OTHER')),
    CONSTRAINT service_request_item_status_valid CHECK (item_status IN ('PENDING', 'IN_PROGRESS', 'REPORT_ISSUED', 'NOT_TESTED')),
    CONSTRAINT service_request_item_reason_present CHECK (item_status <> 'NOT_TESTED'
        OR (not_tested_reason IS NOT NULL AND btrim(not_tested_reason) <> '')),
    CONSTRAINT service_request_item_uq UNIQUE (request_id, equipment_id, service_type)
);

CREATE INDEX service_request_item_equipment_id_idx ON service_request_item (equipment_id);
CREATE INDEX service_request_item_status_idx ON service_request_item (item_status);
