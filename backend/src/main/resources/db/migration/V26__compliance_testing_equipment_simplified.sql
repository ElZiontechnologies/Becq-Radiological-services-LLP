-- Testing equipments keep one validity date and one certificate. Calibration history, intermediate checks and
-- usage history are no longer part of the module.
ALTER TABLE instrument
    ADD COLUMN valid_until DATE,
    ADD COLUMN file_id     BIGINT REFERENCES stored_file (id);

UPDATE instrument i SET valid_until = c.valid_until, file_id = c.file_id
FROM (SELECT DISTINCT ON (instrument_id) instrument_id, valid_until, file_id
      FROM instrument_calibration WHERE active ORDER BY instrument_id, valid_until DESC) c
WHERE c.instrument_id = i.id;

CREATE INDEX instrument_file_id_idx ON instrument (file_id);

DROP TABLE instrument_usage;
DROP TABLE intermediate_check;
DROP TABLE instrument_calibration;
