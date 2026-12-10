-- SRF numbers read BRS/26/RN/0001 again. Those given without the year were all given in 2026.
UPDATE number_series SET prefix = 'BRS/{YY}/RN/' WHERE series = 'REQUEST' AND prefix = 'BRS/RN/';
UPDATE client SET srf_no = 'BRS/26/RN/' || substring(srf_no FROM 8) WHERE srf_no LIKE 'BRS/RN/%';
UPDATE service_request SET request_no = 'BRS/26/RN/' || substring(request_no FROM 8) WHERE request_no LIKE 'BRS/RN/%';
UPDATE srf SET srf_no = 'BRS/26/RN/' || substring(srf_no FROM 8) WHERE srf_no LIKE 'BRS/RN/%';
