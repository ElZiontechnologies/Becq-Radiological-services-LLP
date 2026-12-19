-- Client ID: the client code is the client's one number, shown as 001, 002 … (was CL-0001).
-- The S.No added by V69 was a second number for the same thing, so it goes.
ALTER TABLE client DROP COLUMN serial_no;

UPDATE client
SET client_code = lpad(substring(client_code FROM 4)::bigint::text, 3, '0')
WHERE client_code ~ '^CL-[0-9]+$';

UPDATE number_series SET prefix = '', digits = 3 WHERE series = 'CLIENT';
