-- Accounts: GST invoices and receipts. Owned by the Accounts module; other modules read it only.

-- BECQ's own details printed on invoices. One row. Kept here until the Settings module takes it over.
CREATE TABLE accounts_profile (
    id              SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    company_name    VARCHAR(160) NOT NULL DEFAULT '',
    address         VARCHAR(400) NOT NULL DEFAULT '',
    phone           VARCHAR(40)  NOT NULL DEFAULT '',
    email           VARCHAR(120) NOT NULL DEFAULT '',
    gstin           VARCHAR(15)  NOT NULL DEFAULT '',
    pan             VARCHAR(10)  NOT NULL DEFAULT '',
    bank_name       VARCHAR(120) NOT NULL DEFAULT '',
    bank_account    VARCHAR(40)  NOT NULL DEFAULT '',
    bank_ifsc       VARCHAR(11)  NOT NULL DEFAULT '',
    bank_branch     VARCHAR(120) NOT NULL DEFAULT '',
    upi_id          VARCHAR(80)  NOT NULL DEFAULT '',
    sac_code        VARCHAR(8)   NOT NULL DEFAULT '998346',
    gst_rate        NUMERIC(5,2) NOT NULL DEFAULT 18 CHECK (gst_rate >= 0 AND gst_rate <= 28),
    invoice_prefix  VARCHAR(10)  NOT NULL DEFAULT 'INV',
    payment_days    INTEGER      NOT NULL DEFAULT 30 CHECK (payment_days BETWEEN 0 AND 365),
    terms           VARCHAR(2000) NOT NULL DEFAULT '',
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
INSERT INTO accounts_profile (id) VALUES (1);

-- Invoice numbers restart every financial year (INV/26-27/0001), with no gaps: a number is taken only when an
-- invoice is issued, inside the same transaction.
CREATE TABLE accounts_number (
    series         VARCHAR(20) NOT NULL,
    financial_year VARCHAR(5)  NOT NULL,
    next_number    INTEGER     NOT NULL DEFAULT 1,
    PRIMARY KEY (series, financial_year)
);

CREATE TABLE invoice (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_no        VARCHAR(30) UNIQUE,
    status            VARCHAR(12)   NOT NULL DEFAULT 'DRAFT',
    client_id         BIGINT        NOT NULL REFERENCES client (id),
    request_id        BIGINT REFERENCES service_request (id),
    invoice_date      DATE          NOT NULL,
    due_date          DATE          NOT NULL,
    reference         VARCHAR(120),
    -- The buyer as printed, kept as it was on the day of issue.
    bill_name         VARCHAR(200)  NOT NULL,
    bill_address      VARCHAR(600),
    bill_gstin        VARCHAR(15),
    bill_state        VARCHAR(60)   NOT NULL,
    bill_state_code   CHAR(2)       NOT NULL,
    intra_state       BOOLEAN       NOT NULL,
    gst_rate          NUMERIC(5,2)  NOT NULL,
    taxable           NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst              NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst              NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst              NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off         NUMERIC(6,2)  NOT NULL DEFAULT 0,
    total             NUMERIC(14,2) NOT NULL DEFAULT 0,
    notes             VARCHAR(2000),
    terms             VARCHAR(2000),
    cancel_reason     VARCHAR(500),
    issued_at         TIMESTAMPTZ,
    cancelled_at      TIMESTAMPTZ,
    version           INTEGER       NOT NULL DEFAULT 1,
    created_by        BIGINT REFERENCES app_user (id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT invoice_status_valid CHECK (status IN ('DRAFT', 'ISSUED', 'CANCELLED')),
    CONSTRAINT invoice_number_when_issued CHECK ((status = 'DRAFT') = (invoice_no IS NULL)),
    CONSTRAINT invoice_cancel_has_reason CHECK (status <> 'CANCELLED' OR cancel_reason IS NOT NULL),
    CONSTRAINT invoice_due_after_date CHECK (due_date >= invoice_date)
);
CREATE INDEX invoice_client_idx ON invoice (client_id, invoice_date DESC);
CREATE INDEX invoice_date_idx ON invoice (invoice_date);
CREATE INDEX invoice_created_by_idx ON invoice (created_by);
-- A request is billed on one invoice at a time.
CREATE UNIQUE INDEX invoice_one_per_request ON invoice (request_id) WHERE request_id IS NOT NULL AND status <> 'CANCELLED';

CREATE TABLE invoice_line (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_id    BIGINT        NOT NULL REFERENCES invoice (id) ON DELETE CASCADE,
    position      INTEGER       NOT NULL,
    description   VARCHAR(300)  NOT NULL,
    sac_code      VARCHAR(8)    NOT NULL,
    equipment_id  BIGINT REFERENCES equipment (id),
    quantity      NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
    unit_price    NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
    discount_pct  NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
    amount        NUMERIC(14,2) NOT NULL,
    UNIQUE (invoice_id, position)
);
CREATE INDEX invoice_line_equipment_idx ON invoice_line (equipment_id);

-- Money received against an invoice (AC-06). amount + tds settles that much of the balance.
CREATE TABLE receipt (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_id    BIGINT        NOT NULL REFERENCES invoice (id),
    receipt_date  DATE          NOT NULL,
    amount        NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
    tds           NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tds >= 0),
    mode          VARCHAR(20)   NOT NULL,
    reference     VARCHAR(120),
    notes         VARCHAR(500),
    created_by    BIGINT REFERENCES app_user (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT receipt_mode_valid CHECK (mode IN ('UPI', 'BANK_TRANSFER', 'CHEQUE', 'CASH')),
    CONSTRAINT receipt_not_empty CHECK (amount + tds > 0)
);
CREATE INDEX receipt_invoice_idx ON receipt (invoice_id);
CREATE INDEX receipt_date_idx ON receipt (receipt_date);
CREATE INDEX receipt_created_by_idx ON receipt (created_by);
