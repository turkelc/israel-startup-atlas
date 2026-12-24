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
