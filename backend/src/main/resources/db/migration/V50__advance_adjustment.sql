-- AC-21: a credit note may take an invoice below zero once it is paid; what the client paid over is their advance. It is
-- adjusted against the client's other invoices: each adjustment moves an amount from the invoice in credit (from) to an
-- invoice with money owed (to). Reversed with a reason, never deleted.
CREATE TABLE advance_adjustment (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id       BIGINT        NOT NULL REFERENCES client (id),
    from_invoice_id BIGINT        NOT NULL REFERENCES invoice (id),
    to_invoice_id   BIGINT        NOT NULL REFERENCES invoice (id),
    adjust_date     DATE          NOT NULL,
    amount          NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    created_by      BIGINT REFERENCES app_user (id),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    reversed_at     TIMESTAMPTZ,
    reversed_by     BIGINT REFERENCES app_user (id),
    reverse_reason  VARCHAR(500),
    CONSTRAINT advance_adjustment_two_invoices CHECK (from_invoice_id <> to_invoice_id),
    CONSTRAINT advance_adjustment_reversal_has_reason CHECK (reversed_at IS NULL OR reverse_reason IS NOT NULL)
);
CREATE INDEX advance_adjustment_from_idx ON advance_adjustment (from_invoice_id);
CREATE INDEX advance_adjustment_to_idx ON advance_adjustment (to_invoice_id);
