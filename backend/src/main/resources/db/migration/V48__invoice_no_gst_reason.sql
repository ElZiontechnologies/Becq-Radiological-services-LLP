-- AC-25: an invoice issued without GST says why (for example, the client is not registered or the service is exempt).
ALTER TABLE invoice ADD COLUMN no_gst_reason VARCHAR(500);
