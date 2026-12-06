-- One SRF number per hospital, kept for good: its first request's number becomes the client's SRF, and every
-- request of that client (any machine, any year, any visit) carries that same number.

ALTER TABLE client ADD COLUMN srf_no VARCHAR(30);

UPDATE client c
SET srf_no = first.request_no
FROM (
    SELECT DISTINCT ON (client_id) client_id, request_no
    FROM service_request
    ORDER BY client_id, request_date, id
) first
WHERE first.client_id = c.id;

CREATE UNIQUE INDEX client_srf_no_key ON client (upper(srf_no));

ALTER TABLE service_request DROP CONSTRAINT service_request_request_no_key;

UPDATE service_request r
SET request_no = c.srf_no
FROM client c
WHERE c.id = r.client_id AND r.request_no <> c.srf_no;

CREATE INDEX service_request_request_no_idx ON service_request (upper(request_no));
