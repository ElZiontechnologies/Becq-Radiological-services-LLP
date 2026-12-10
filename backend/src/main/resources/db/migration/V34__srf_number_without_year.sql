-- New SRF numbers read BRS/RN/0001, as on the office's form. Numbers already given are not changed.
UPDATE number_series SET prefix = 'BRS/RN/' WHERE series = 'REQUEST' AND prefix = 'BRS/{YY}/RN/';
