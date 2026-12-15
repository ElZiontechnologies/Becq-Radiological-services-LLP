-- A receipt recorded by mistake is reversed with a reason, never deleted: its number stays used and it stays in the books,
-- but it no longer counts as money received.
ALTER TABLE receipt ADD COLUMN reversed_at    TIMESTAMPTZ;
ALTER TABLE receipt ADD COLUMN reversed_by    BIGINT REFERENCES app_user (id);
ALTER TABLE receipt ADD COLUMN reverse_reason VARCHAR(500);
ALTER TABLE receipt ADD CONSTRAINT receipt_reversal_has_reason CHECK (reversed_at IS NULL OR reverse_reason IS NOT NULL);
