-- Read-only. What apply.sql will change, as it stands now. Production ids from the public API (19 Dec 2026).
-- 1. Rounds (expected before: 308 Undisclosed $21M, 429 Series A $64M, 414 Undisclosed $220M, 367 Undisclosed $60M)
SELECT r.id, c.slug, r.round_type, r.announced_date, r.amount_usd, r.reported_total_usd, r.source_url,
  (SELECT COUNT(*) FROM round_investors ri WHERE ri.round_id = r.id) AS investors
FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE r.id IN (308, 429, 414, 367, 292, 592, 733, 965) ORDER BY c.slug, r.announced_date DESC;
-- 2. Act Security has no Series A row yet (expected 0)
SELECT COUNT(*) AS act_series_a FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A';
-- 3. Companies
SELECT id, slug, website, domain, logo_url, website_status, ats_provider, total_funding_usd, last_round_type, valuation_source, hidden_reason, substr(tagline, 1, 50) AS tagline
FROM companies WHERE id IN (300, 461, 438, 378, 274, 556, 875) ORDER BY id;
-- 4. Rows that move from Scala Bio (556) to Scala Biodesign (274)
SELECT 'job_postings' AS t, COUNT(*) FROM job_postings WHERE company_id = 556
UNION ALL SELECT 'investor_portfolio', COUNT(*) FROM investor_portfolio WHERE company_id = 556
UNION ALL SELECT 'news_signals', COUNT(*) FROM news_signals WHERE matched_company_id = 556
UNION ALL SELECT 'company_events', COUNT(*) FROM company_events WHERE company_id = 556;
-- 5. Investors apply.sql links, and whether each already exists (missing ones are created)
SELECT s.slug, i.id, i.name, i.type FROM (SELECT 'brewer-lane-ventures' AS slug UNION ALL SELECT 'box-group' UNION ALL SELECT 'crystal-venture-partners'
  UNION ALL SELECT 'sv-angel' UNION ALL SELECT 'avid-ventures' UNION ALL SELECT 'verissimo-ventures' UNION ALL SELECT 'blank-ventures'
  UNION ALL SELECT 'zeev-ventures' UNION ALL SELECT 'aleph' UNION ALL SELECT 'nordstar' UNION ALL SELECT 'm-fund' UNION ALL SELECT 'liontree'
  UNION ALL SELECT 'dan-senor' UNION ALL SELECT 'team8' UNION ALL SELECT 'bessemer-venture-partners' UNION ALL SELECT 'hetz-ventures'
  UNION ALL SELECT 'notable-capital' UNION ALL SELECT 'startpoint-capital' UNION ALL SELECT 'svci') s
LEFT JOIN investors i ON i.slug = s.slug;
