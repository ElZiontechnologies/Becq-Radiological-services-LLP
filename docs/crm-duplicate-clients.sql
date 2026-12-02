-- Read only. Lists clients that share a name and a city, which the app now refuses for new saves.
-- Run before merging records by hand: psql "$DB" -f docs/crm-duplicate-clients.sql
SELECT c.name_norm AS name, lower(c.city) AS city,
       string_agg(c.client_code || ' (' || COALESCE(c.gstin, 'no GSTIN') || ')', ', ' ORDER BY c.client_code) AS clients
FROM client c
GROUP BY c.name_norm, lower(c.city)
HAVING count(*) > 1
ORDER BY 1, 2;
