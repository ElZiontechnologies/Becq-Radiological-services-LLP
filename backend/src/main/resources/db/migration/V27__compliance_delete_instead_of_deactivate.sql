-- Records are deleted instead of deactivated. Every deletion is still written to compliance_audit.
-- Rows that were inactive show up in the lists again and can be deleted there.
DROP INDEX becq_authorisation_certificate_no_uq;
DROP INDEX becq_authorisation_valid_until_idx;

-- An inactive row may repeat the number of a newer one; the older copy gets a suffix so the numbers stay unique
UPDATE becq_authorisation a SET certificate_no = left(a.certificate_no, 45) || ' (old ' || a.id || ')'
WHERE NOT a.active AND EXISTS (SELECT 1 FROM becq_authorisation b
    WHERE b.id <> a.id AND upper(b.certificate_no) = upper(a.certificate_no) AND (b.active OR b.id > a.id));

ALTER TABLE becq_authorisation DROP COLUMN active;
ALTER TABLE instrument DROP COLUMN active;

CREATE UNIQUE INDEX becq_authorisation_certificate_no_uq ON becq_authorisation (upper(certificate_no));
CREATE INDEX becq_authorisation_valid_until_idx ON becq_authorisation (valid_until);
