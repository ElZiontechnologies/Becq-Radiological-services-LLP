-- AC-19: every receipt has its own number, RCT/26-27/0001, counted per financial year (1 April) like invoices.
ALTER TABLE receipt ADD COLUMN receipt_no VARCHAR(30);

-- Receipts made before this get their numbers in date order within their financial year.
WITH numbered AS (
    SELECT id,
           to_char(fy % 100, 'FM00') || '-' || to_char((fy + 1) % 100, 'FM00') AS financial_year,
           row_number() OVER (PARTITION BY fy ORDER BY receipt_date, id) AS n
    FROM (SELECT id, receipt_date,
                 CASE WHEN extract(MONTH FROM receipt_date) >= 4 THEN extract(YEAR FROM receipt_date)
                      ELSE extract(YEAR FROM receipt_date) - 1 END::int AS fy
          FROM receipt) r
)
-- At least four digits, more past 9999, as the app writes them (to_char would print #### and lpad would cut).
UPDATE receipt rc SET receipt_no = 'RCT/' || numbered.financial_year || '/'
    || lpad(numbered.n::text, greatest(4, length(numbered.n::text)), '0')
FROM numbered WHERE numbered.id = rc.id;

-- The next new receipt carries on after the last one given above.
INSERT INTO accounts_number (series, financial_year, next_number)
SELECT 'RECEIPT', split_part(receipt_no, '/', 2), max(split_part(receipt_no, '/', 3)::int) + 1
FROM receipt GROUP BY split_part(receipt_no, '/', 2)
ON CONFLICT (series, financial_year) DO UPDATE SET next_number = EXCLUDED.next_number;

ALTER TABLE receipt ALTER COLUMN receipt_no SET NOT NULL;
ALTER TABLE receipt ADD CONSTRAINT receipt_no_unique UNIQUE (receipt_no);
