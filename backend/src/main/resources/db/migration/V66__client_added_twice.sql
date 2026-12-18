-- A client the user chose to add although the same one is already there (an import row that repeats another).
-- Only such a client may share its name and city, or name and GSTIN, with another.
ALTER TABLE client ADD COLUMN added_twice BOOLEAN NOT NULL DEFAULT false;

DROP INDEX client_name_gstin_uq;
DROP INDEX client_name_city_uq;
CREATE UNIQUE INDEX client_name_gstin_uq ON client (name_norm, gstin) WHERE gstin IS NOT NULL AND NOT added_twice;
CREATE UNIQUE INDEX client_name_city_uq ON client (name_norm, lower(city)) WHERE gstin IS NULL AND NOT added_twice;
