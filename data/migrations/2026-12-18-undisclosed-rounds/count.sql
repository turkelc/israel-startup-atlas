-- Read-only. How many rounds have no stage ("Undisclosed" or empty), and which of them the nightly backfill reaches
-- first (round-type-from-articles: the largest first, 40 rounds a night shared with the other source checks).

-- 1. Totals: all rounds, visible companies only, with an amount, and the part that is already a Google News or
--    publisher-article item in the queue (no investors yet) vs. the part the type lookup takes.
SELECT
  COUNT(*) AS undisclosed_rounds,
  SUM(c.hidden_reason IS NULL) AS of_visible_companies,
  SUM(c.hidden_reason IS NULL AND r.amount_usd IS NOT NULL) AS visible_with_amount,
  SUM(c.hidden_reason IS NULL AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = r.id)) AS visible_without_investors
FROM funding_rounds r
LEFT JOIN companies c ON c.id = r.company_id
WHERE r.round_type IS NULL OR trim(r.round_type) = '' OR lower(trim(r.round_type)) = 'undisclosed';

-- 2. Share of all rounds of visible companies.
SELECT
  COUNT(*) AS rounds_of_visible_companies,
  SUM(r.round_type IS NULL OR trim(r.round_type) = '' OR lower(trim(r.round_type)) = 'undisclosed') AS undisclosed,
  ROUND(100.0 * SUM(r.round_type IS NULL OR trim(r.round_type) = '' OR lower(trim(r.round_type)) = 'undisclosed') / COUNT(*), 1) AS pct
FROM funding_rounds r JOIN companies c ON c.id = r.company_id AND c.hidden_reason IS NULL;

-- 3. The 40 largest (the first night's share, if no other source check takes the slots).
SELECT r.id, c.slug, r.announced_date, r.amount_usd, r.source_url
FROM funding_rounds r JOIN companies c ON c.id = r.company_id AND c.hidden_reason IS NULL
WHERE r.round_type IS NULL OR trim(r.round_type) = '' OR lower(trim(r.round_type)) = 'undisclosed'
ORDER BY r.amount_usd IS NULL, r.amount_usd DESC, r.announced_date DESC
LIMIT 40;
