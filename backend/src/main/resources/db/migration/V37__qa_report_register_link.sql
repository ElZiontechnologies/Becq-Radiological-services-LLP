-- The machine and service request an issued QA report was recorded against in the ULR register. Set when the report
-- is authorised; an amendment keeps the links of the report it replaces. Empty when the machine is not registered.
ALTER TABLE qa_report
    ADD COLUMN equipment_id BIGINT REFERENCES equipment (id),
    ADD COLUMN request_id   BIGINT REFERENCES service_request (id);
