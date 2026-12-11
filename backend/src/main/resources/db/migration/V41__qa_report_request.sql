-- The service request an issued QA report was recorded on in the ULR register (V39 has its machine). Set when the
-- report is authorised; an amendment keeps the request of the report it replaces.
ALTER TABLE qa_report ADD COLUMN request_id BIGINT REFERENCES service_request (id);
