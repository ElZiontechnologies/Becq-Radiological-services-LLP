-- Only the AERB eLORA and PACS / RIS portals are kept in the vault.
ALTER TABLE vault_credential
    DROP CONSTRAINT vault_credential_portal_valid,
    ADD CONSTRAINT vault_credential_portal_valid CHECK (portal IN ('AERB_ELORA', 'PACS_RIS'));
