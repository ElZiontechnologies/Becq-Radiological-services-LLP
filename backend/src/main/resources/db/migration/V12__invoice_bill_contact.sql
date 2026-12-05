-- The buyer's phone and email, printed under "Bill To" and kept as they were on the day of issue.
ALTER TABLE invoice
    ADD COLUMN bill_phone VARCHAR(40),
    ADD COLUMN bill_email VARCHAR(120);
