-- A ULR number identifies one NABL report, so it may be used on one item only.
CREATE UNIQUE INDEX service_request_item_ulr_uq ON service_request_item (ulr_no) WHERE ulr_no IS NOT NULL;

-- The address QR stickers link to, e.g. https://qa.example.com. Empty: the address the page was opened from.
INSERT INTO app_setting (key, value) VALUES ('public_base_url', '') ON CONFLICT (key) DO NOTHING;
