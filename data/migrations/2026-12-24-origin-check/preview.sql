-- Read-only. The 8 companies the health mail lists as "hidden until Israeli origin is confirmed", and what created each.
-- 1. The companies (expected: all 8 with hidden_reason "pending review: Israeli origin not stated in the source")
SELECT id, slug, name, hidden_reason, israel_evidence, created_at FROM companies
WHERE slug IN ('terra-security', 'sela', 'ngrid', 'cmg', 'cellebrite', 'enlight', 'tat-technologies', 'company-1797366121051', 'irregular')
ORDER BY created_at;
-- 2. Their rounds: none expected for Cellebrite, Enlight, TAT and Sela. A bond, debt or offering here would also be
--    "not a startup event"; apply.sql then leaves the company as it is (its statement needs "no rounds").
SELECT c.slug, r.id, r.round_type, r.announced_date, r.amount_usd, r.source_url, r.notes FROM funding_rounds r JOIN companies c ON c.id = r.company_id
WHERE c.slug IN ('terra-security', 'sela', 'ngrid', 'cmg', 'cellebrite', 'enlight', 'tat-technologies', 'company-1797366121051')
ORDER BY c.slug, r.announced_date;
-- 3. Their exits. Expected: Terra acquired by Palo Alto Networks; for Cellebrite, Enlight, TAT and Sela an "exit" whose
--    headline (summary) makes the company the buyer, i.e. the deal stored the wrong way round.
SELECT c.slug, a.id, a.acquirer_name, a.exit_type, a.announced_date, a.price_usd, a.summary, a.source_url FROM acquisitions a JOIN companies c ON c.id = a.target_company_id
WHERE c.slug IN ('terra-security', 'sela', 'ngrid', 'cmg', 'cellebrite', 'enlight', 'tat-technologies', 'company-1797366121051')
ORDER BY c.slug;
-- 4. Stored headlines that name them (the text the new check reads before any search)
SELECT id, published_at, source, title, url, matched_company_id FROM news_signals
WHERE title LIKE '%Terra%' OR title LIKE '%Sela%' OR title LIKE '%nGrid%' OR title LIKE '%CMG%' OR title LIKE '%Cellebrite%'
   OR title LIKE '%Enlight%' OR title LIKE '%TAT Technologies%' OR title LIKE '%אירגיולר%' OR title LIKE '%Irregular%'
ORDER BY published_at DESC LIMIT 60;
-- 5. Rows that move from אירגיולר to Irregular
SELECT 'job_postings' AS t, COUNT(*) FROM job_postings WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051')
UNION ALL SELECT 'investor_portfolio', COUNT(*) FROM investor_portfolio WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051')
UNION ALL SELECT 'news_signals', COUNT(*) FROM news_signals WHERE matched_company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051')
UNION ALL SELECT 'company_events', COUNT(*) FROM company_events WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051');
-- 6. Terra: company 562 (expected: Palo Alto Networks, hidden as not Israeli) and the Terra headlines matched to 562 or 1014
SELECT id, slug, name, hidden_reason FROM companies WHERE id IN (562, 1014);
SELECT id, matched_company_id, published_at, source, title FROM news_signals
WHERE matched_company_id IN (562, 1014) AND (title LIKE '%Terra%' OR summary LIKE '%Terra%') ORDER BY published_at;
-- 7. Terra's two exits (expected 206 Palo Alto Networks $500M, 207 Palo Alto $550M)
SELECT id, target_company_id, acquirer_name, announced_date, price_usd, source_url, other_sources FROM acquisitions WHERE id IN (206, 207);
-- 8. Irregular (990) and its Hebrew duplicate (989): rounds of each. Rounds only 989 has (e.g. 1006) move to 990.
SELECT r.company_id, r.id, r.round_type, r.announced_date, r.amount_usd, r.source_url,
  (SELECT COUNT(*) FROM round_investors ri WHERE ri.round_id = r.id) AS investors,
  CASE WHEN r.company_id = 989 AND NOT EXISTS (SELECT 1 FROM funding_rounds k WHERE k.company_id = 990 AND substr(k.announced_date, 1, 7) = substr(r.announced_date, 1, 7)
    AND (k.amount_usd = r.amount_usd OR abs(k.amount_usd - r.amount_usd) <= 0.1 * k.amount_usd)) THEN 'moves to 990' ELSE '' END AS action
FROM funding_rounds r WHERE r.company_id IN (989, 990) ORDER BY r.company_id, r.announced_date;
-- 9. Vetric: companies 956 and 1002, their history (rounds, exits, jobs, news) and the headlines matched to each.
--    956 named "Vetric": merged into 1002 if 1002's history >= 956's. Otherwise only Vetric headlines move.
SELECT c.id, c.slug, c.name, c.hidden_reason,
  (SELECT COUNT(*) FROM funding_rounds WHERE company_id = c.id) AS rounds, (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = c.id) AS exits,
  (SELECT COUNT(*) FROM job_postings WHERE company_id = c.id) AS jobs, (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = c.id) AS news
FROM companies c WHERE c.id IN (956, 1002);
SELECT id, matched_company_id, published_at, source, title FROM news_signals WHERE matched_company_id IN (956, 1002) ORDER BY published_at;
SELECT id, target_company_id, acquirer_name, announced_date, price_usd, source_url FROM acquisitions WHERE target_company_id IN (956, 1002);
