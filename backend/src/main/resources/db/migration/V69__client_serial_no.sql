-- S.No: every client gets a permanent number, 1, 2, 3 … in the order it was added (manual or import).
-- The clients already in the database are numbered here, oldest first; a deleted client's number is never reused.
ALTER TABLE client ADD COLUMN serial_no INTEGER;

UPDATE client c SET serial_no = n.no
FROM (SELECT id, row_number() OVER (ORDER BY id) AS no FROM client) n
WHERE n.id = c.id;

CREATE SEQUENCE client_serial_no_seq OWNED BY client.serial_no;
SELECT setval('client_serial_no_seq', COALESCE((SELECT max(serial_no) FROM client), 0) + 1, false);

ALTER TABLE client ALTER COLUMN serial_no SET DEFAULT nextval('client_serial_no_seq');
ALTER TABLE client ALTER COLUMN serial_no SET NOT NULL;
ALTER TABLE client ADD CONSTRAINT client_serial_no_key UNIQUE (serial_no);
