-- One name in two states is two clients, also while neither has a city yet.
DROP INDEX client_name_city_uq;
CREATE UNIQUE INDEX client_name_city_uq ON client (name_norm, lower(city), state) WHERE gstin IS NULL AND NOT added_twice;
