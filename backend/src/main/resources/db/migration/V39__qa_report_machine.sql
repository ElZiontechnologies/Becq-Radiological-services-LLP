-- Which machine a QA report is for, so a machine's QR code can show its own reports and no other machine's.
-- Set when a test is started from the machine (Start QA). Adds only: no report is changed except for this link.
ALTER TABLE qa_report ADD COLUMN equipment_id BIGINT REFERENCES equipment (id) ON DELETE SET NULL;

CREATE INDEX qa_report_equipment_idx ON qa_report (equipment_id) WHERE equipment_id IS NOT NULL;

-- Reports written before this link existed are linked only when it cannot be wrong: the serial no. (compared the
-- way the Equipment Register compares serials), the machine type and the client name each match, and exactly one
-- machine matches all three. Anything less certain stays unlinked rather than risk showing a report on the wrong
-- machine.
WITH report_type (report_modality, equipment_modality) AS (
    VALUES ('FIXED', 'FIXED_RADIOGRAPHY'), ('MOBILE', 'MOBILE_PORTABLE_RADIOGRAPHY'), ('CARM', 'C_ARM'),
           ('CATH', 'CATH_LAB'), ('MAMMO', 'MAMMOGRAPHY'), ('IOPA', 'IOPA'), ('OPG', 'OPG'), ('CBCT', 'CBCT'),
           ('BMD', 'BMD')
), candidate AS (
    SELECT r.id AS report_id, e.id AS equipment_id
    FROM qa_report r
    JOIN report_type t ON t.report_modality = r.modality
    JOIN equipment e ON e.modality = t.equipment_modality
                    AND e.serial_norm = upper(regexp_replace(coalesce(r.serial_no, ''), '[\s/-]', '', 'g'))
    JOIN client c ON c.id = e.client_id
                 AND lower(btrim(c.name)) = lower(btrim(coalesce(r.customer_name, '')))
    WHERE r.equipment_id IS NULL
      AND btrim(coalesce(r.serial_no, '')) <> ''
), sure AS (
    SELECT report_id, min(equipment_id) AS equipment_id
    FROM candidate
    GROUP BY report_id
    HAVING count(*) = 1
)
UPDATE qa_report r
SET equipment_id = sure.equipment_id
FROM sure
WHERE r.id = sure.report_id;
