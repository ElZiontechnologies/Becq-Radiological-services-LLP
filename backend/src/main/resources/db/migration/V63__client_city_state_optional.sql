-- An imported client may have no city or state yet: they are then empty text, filled in later on the client's form.
ALTER TABLE client DROP CONSTRAINT client_city_present;
ALTER TABLE client DROP CONSTRAINT client_state_code_format;
ALTER TABLE client ADD CONSTRAINT client_state_code_format
    CHECK (state_code ~ '^[0-9]{2}$' OR (btrim(state_code) = '' AND state = ''));
