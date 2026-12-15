-- FR-AC-04: one receipt can be spread over several invoices of a client. It keeps one number; each invoice it pays
-- has its own row under that number, with the part of the amount and TDS that went to it.
ALTER TABLE receipt DROP CONSTRAINT receipt_no_unique;
ALTER TABLE receipt ADD CONSTRAINT receipt_no_invoice_unique UNIQUE (receipt_no, invoice_id);
