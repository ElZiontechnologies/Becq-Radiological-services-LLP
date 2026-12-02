-- A ULR number identifies one NABL report, so it may be used on one item only.
CREATE UNIQUE INDEX service_request_item_ulr_uq ON service_request_item (ulr_no) WHERE ulr_no IS NOT NULL;
