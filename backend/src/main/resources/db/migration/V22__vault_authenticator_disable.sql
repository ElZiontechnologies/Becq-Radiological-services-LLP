-- An Admin's authenticator can be switched off for a while without setting it up again.
ALTER TABLE vault_authenticator ADD COLUMN disabled BOOLEAN NOT NULL DEFAULT FALSE;
