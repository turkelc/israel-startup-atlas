-- Preview (read only): the 8 companies, and what is linked to them. Expect 8 rows, all with hidden_reason empty.
SELECT id, slug, name, origin, hidden_reason, created_at FROM companies
WHERE (id, slug) IN (VALUES (993, 'former-israeli-intelligence-researchers'), (994, 'former-idf-cyber-officers'),
  (995, 'r-squared'), (996, 'arrow-3-and-barak-mx-motor-maker'), (997, 'former-coinbase-executives'), (998, 'anthropic'),
  (999, 'former-nexar-ai-researchers'), (623, 'the-ai-native-identity-operating-system'))
ORDER BY id;

-- Linked rows (kept; hidden with their company). Expect rounds 7, exits 1, events 0, jobs about 730, portfolio links ≥ 1.
SELECT
  (SELECT COUNT(*) FROM funding_rounds WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS rounds,
  (SELECT COUNT(*) FROM acquisitions WHERE target_company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS exits,
  (SELECT COUNT(*) FROM company_events WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS events,
  (SELECT COUNT(*) FROM job_postings WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS jobs,
  (SELECT COUNT(*) FROM investor_portfolio WHERE company_id IN (623, 993, 994, 995, 996, 997, 998, 999)) AS portfolio_links;

-- The rounds, with their sources.
SELECT r.id, c.slug, r.round_type, r.amount_usd, r.announced_date, r.source_url FROM funding_rounds r
JOIN companies c ON c.id = r.company_id WHERE r.company_id IN (623, 993, 994, 995, 996, 997, 998, 999) ORDER BY r.id;

-- The right matches: Oak (360) and the investor R-Squared Ventures (1064). Expect 2 rows.
SELECT 'company' AS kind, id, slug, name, hidden_reason FROM companies WHERE id = 360 AND slug = 'oak'
UNION ALL SELECT 'investor', id, slug, name, NULL FROM investors WHERE id = 1064 AND slug = 'r-squared-ventures';
