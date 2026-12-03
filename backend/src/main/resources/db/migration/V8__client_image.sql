-- One photo per hospital, shown on its Equipment Register card. Kept apart from client so lists never read the bytes.
-- The browser shrinks a photo to a JPEG before upload; the server still checks the type and the size.
CREATE TABLE client_image (
    client_id    BIGINT       PRIMARY KEY REFERENCES client (id),
    content_type VARCHAR(20)  NOT NULL,
    bytes        BYTEA        NOT NULL,
    updated_by   BIGINT       REFERENCES app_user (id),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT client_image_type_valid CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    CONSTRAINT client_image_size_valid CHECK (octet_length(bytes) BETWEEN 1 AND 900000)
);
