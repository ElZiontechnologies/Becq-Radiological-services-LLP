-- SC-10: a visit covers the machines picked for it, so one request can be split over several visits (days). A
-- machine's line on the request is on at most one visit that is not cancelled; "open" is FALSE once its visit is
-- cancelled, and the row stays as the record of what that visit covered.
CREATE TABLE visit_machine (
    visit_id        BIGINT  NOT NULL REFERENCES visit (id),
    request_item_id BIGINT  NOT NULL REFERENCES service_request_item (id),
    open            BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (visit_id, request_item_id)
);
CREATE UNIQUE INDEX visit_machine_one_open_visit ON visit_machine (request_item_id) WHERE open;

-- Every visit so far covered its whole request.
INSERT INTO visit_machine (visit_id, request_item_id, open)
SELECT v.id, i.id, v.cancelled_at IS NULL
FROM visit v
JOIN service_request_item i ON i.request_id = v.request_id;

DROP INDEX visit_one_open_per_request;
