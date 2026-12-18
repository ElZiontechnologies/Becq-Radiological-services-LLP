-- Columns of the office's own Excel sheets that the client form has no field for, kept as label and value.
CREATE TABLE client_extra (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id BIGINT       NOT NULL REFERENCES client (id) ON DELETE CASCADE,
    label     VARCHAR(60)  NOT NULL,
    value     VARCHAR(500) NOT NULL
);
CREATE UNIQUE INDEX client_extra_label_uq ON client_extra (client_id, lower(label));
CREATE INDEX client_extra_label_idx ON client_extra (lower(label));
