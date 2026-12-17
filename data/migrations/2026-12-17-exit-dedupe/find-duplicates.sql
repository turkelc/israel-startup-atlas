-- Read-only. Other exit duplicates in production: two acquisitions of the same company announced within 30 days of
-- each other, or with the same buyer name at any date. IPOs are left out. Changes nothing; send me the output and I
-- write the fix for the pairs that are really one deal.
-- hint: 'same buyer' | 'description' (a buyer name like "Israeli defence company") | 'hebrew' | 'two named buyers'
-- ('two named buyers' usually means two real deals; check the sources).
SELECT
  a.target_company_id AS company_id,
  c.slug,
  CASE WHEN c.hidden_reason IS NULL THEN 'visible' ELSE 'hidden' END AS company,
  a.id AS exit_a, a.acquirer_name AS buyer_a, a.announced_date AS date_a,
  b.id AS exit_b, b.acquirer_name AS buyer_b, b.announced_date AS date_b,
  CASE
    WHEN lower(trim(a.acquirer_name)) = lower(trim(b.acquirer_name)) THEN 'same buyer'
    WHEN a.acquirer_name GLOB '*[א-ת]*' OR b.acquirer_name GLOB '*[א-ת]*' THEN 'hebrew'
    WHEN lower(a.acquirer_name) GLOB '*israeli*' OR lower(b.acquirer_name) GLOB '*israeli*'
      OR lower(a.acquirer_name) LIKE 'a %' OR lower(b.acquirer_name) LIKE 'a %'
      OR lower(a.acquirer_name) LIKE 'an %' OR lower(b.acquirer_name) LIKE 'an %'
      OR lower(a.acquirer_name) LIKE '%undisclosed%' OR lower(b.acquirer_name) LIKE '%undisclosed%' THEN 'description'
    ELSE 'two named buyers'
  END AS hint,
  a.source_url AS source_a, b.source_url AS source_b
FROM acquisitions a
JOIN acquisitions b ON b.target_company_id = a.target_company_id AND b.id > a.id
LEFT JOIN companies c ON c.id = a.target_company_id
WHERE COALESCE(a.exit_type, 'Acquisition') <> 'IPO' AND COALESCE(b.exit_type, 'Acquisition') <> 'IPO'
  AND (abs(julianday(substr(a.announced_date, 1, 10)) - julianday(substr(b.announced_date, 1, 10))) <= 30
       OR lower(trim(a.acquirer_name)) = lower(trim(b.acquirer_name)))
ORDER BY company DESC, a.target_company_id, a.id, b.id;
