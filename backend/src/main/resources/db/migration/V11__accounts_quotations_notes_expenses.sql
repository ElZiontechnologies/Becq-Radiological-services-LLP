-- Accounts, second part: quotations (AC-02), credit and debit notes (AC-08) and expenses (AC-09).

-- A price offer before the work. Numbered when made (QT/26-27/0001); not a tax document.
CREATE TABLE quotation (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    quote_no      VARCHAR(30)   NOT NULL UNIQUE,
    status        VARCHAR(10)   NOT NULL DEFAULT 'DRAFT',
    client_id     BIGINT        NOT NULL REFERENCES client (id),
    quote_date    DATE          NOT NULL,
    valid_until   DATE          NOT NULL,
    reference     VARCHAR(120),
    intra_state   BOOLEAN       NOT NULL,
    gst_rate      NUMERIC(5,2)  NOT NULL,
    taxable       NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off     NUMERIC(6,2)  NOT NULL DEFAULT 0,
    total         NUMERIC(14,2) NOT NULL DEFAULT 0,
    notes         VARCHAR(2000),
    terms         VARCHAR(2000),
    -- The invoice made from it, once converted.
    invoice_id    BIGINT REFERENCES invoice (id) ON DELETE SET NULL,
    version       INTEGER       NOT NULL DEFAULT 1,
    created_by    BIGINT REFERENCES app_user (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT quotation_status_valid CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED')),
    CONSTRAINT quotation_valid_after_date CHECK (valid_until >= quote_date)
);
CREATE INDEX quotation_client_idx ON quotation (client_id, quote_date DESC);
CREATE INDEX quotation_invoice_idx ON quotation (invoice_id);
CREATE INDEX quotation_created_by_idx ON quotation (created_by);

CREATE TABLE quotation_line (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    quotation_id  BIGINT        NOT NULL REFERENCES quotation (id) ON DELETE CASCADE,
    position      INTEGER       NOT NULL,
    description   VARCHAR(300)  NOT NULL,
    sac_code      VARCHAR(8)    NOT NULL,
    equipment_id  BIGINT REFERENCES equipment (id),
    quantity      NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
    unit_price    NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
    discount_pct  NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
    amount        NUMERIC(14,2) NOT NULL,
    UNIQUE (quotation_id, position)
);
CREATE INDEX quotation_line_equipment_idx ON quotation_line (equipment_id);

-- A credit note lowers what an issued invoice asks for (a discount given later, a wrong amount); a debit note raises
-- it. Taxed the same way as the invoice. Numbered per financial year: CN/26-27/0001, DN/26-27/0001.
CREATE TABLE invoice_note (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note_no       VARCHAR(30)   NOT NULL UNIQUE,
    kind          VARCHAR(6)    NOT NULL,
    status        VARCHAR(10)   NOT NULL DEFAULT 'ISSUED',
    invoice_id    BIGINT        NOT NULL REFERENCES invoice (id),
    note_date     DATE          NOT NULL,
    reason        VARCHAR(500)  NOT NULL,
    taxable       NUMERIC(14,2) NOT NULL CHECK (taxable > 0),
    cgst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst          NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off     NUMERIC(6,2)  NOT NULL DEFAULT 0,
    total         NUMERIC(14,2) NOT NULL,
    cancel_reason VARCHAR(500),
    cancelled_at  TIMESTAMPTZ,
    created_by    BIGINT REFERENCES app_user (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT invoice_note_kind_valid CHECK (kind IN ('CREDIT', 'DEBIT')),
    CONSTRAINT invoice_note_status_valid CHECK (status IN ('ISSUED', 'CANCELLED')),
    CONSTRAINT invoice_note_cancel_has_reason CHECK (status <> 'CANCELLED' OR cancel_reason IS NOT NULL)
);
CREATE INDEX invoice_note_invoice_idx ON invoice_note (invoice_id);
CREATE INDEX invoice_note_date_idx ON invoice_note (note_date);
CREATE INDEX invoice_note_created_by_idx ON invoice_note (created_by);

-- What BECQ spends: travel, calibration, consumables, other; linked to a service request where it was for one.
CREATE TABLE expense (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    expense_date  DATE          NOT NULL,
    category      VARCHAR(20)   NOT NULL,
    description   VARCHAR(300)  NOT NULL,
    amount        NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    paid_to       VARCHAR(160),
    mode          VARCHAR(20)   NOT NULL,
    reference     VARCHAR(120),
    request_id    BIGINT REFERENCES service_request (id),
    created_by    BIGINT REFERENCES app_user (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT expense_category_valid CHECK (category IN ('TRAVEL', 'CALIBRATION', 'CONSUMABLES', 'OTHER')),
    CONSTRAINT expense_mode_valid CHECK (mode IN ('UPI', 'BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD'))
);
CREATE INDEX expense_date_idx ON expense (expense_date);
CREATE INDEX expense_request_idx ON expense (request_id);
CREATE INDEX expense_created_by_idx ON expense (created_by);
