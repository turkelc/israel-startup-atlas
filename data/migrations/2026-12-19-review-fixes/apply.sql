-- Manual-review fixes (19 Dec 2026). Production ids from the live site's public API on 19 Dec 2026.
-- Every change carries its source URL (in funding_rounds.source_url / notes, round_investors.source_urls, or the
-- comment above it). Nothing is deleted. Every statement checks its row (id together with slug, company or the
-- current value), so running the file twice changes nothing the second time. See README.md.

-- 0. New investors, named verbatim in the articles below (type from the name alone, as the pipeline does)
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'brewer-lane-ventures', 'Brewer Lane Ventures', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'brewer-lane-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'box-group', 'Box Group', 'Unclassified', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'box-group');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'crystal-venture-partners', 'Crystal Venture Partners', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'crystal-venture-partners');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'avid-ventures', 'Avid Ventures', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'avid-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'blank-ventures', 'Blank Ventures', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'blank-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'nordstar', 'NordStar', 'Unclassified', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'nordstar');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'startpoint-capital', 'Startpoint Capital', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'startpoint-capital');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'svci', 'SVCI', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'svci');

-- 1. Novella: the round is the $16M Series A; $21M is the total raised to date.
--    https://www.calcalistech.com/ctechnews/article/bjo3aefyge: "The round includes a recently closed $16 million Series A led by Brewer Lane Ventures"
--    https://www.ynetnews.com/business/article/s1zk4sq1zg: "has raised $21 million to date, including a recently closed $16 million Series A round"
UPDATE funding_rounds SET round_type = 'Series A', amount_usd = 16000000, reported_total_usd = 21000000, source_url = 'https://www.calcalistech.com/ctechnews/article/bjo3aefyge',
  notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Series A $16M as written in https://www.calcalistech.com/ctechnews/article/bjo3aefyge and https://www.ynetnews.com/business/article/s1zk4sq1zg; $21M is the total raised to date. Earlier source: https://www.reinsurancene.ws/ai-powered-wholesale-broker-novella-raises-21m-for-us-expansion/ (the $21M total)'
WHERE id = 308 AND company_id = 300 AND round_type = 'Undisclosed' AND amount_usd = 21000000;
UPDATE companies SET
  total_funding_usd = MAX((SELECT COALESCE(SUM(amount_usd), 0) FROM funding_rounds WHERE company_id = 300),
                          COALESCE((SELECT reported_total_usd FROM funding_rounds WHERE company_id = 300 AND reported_total_usd IS NOT NULL ORDER BY announced_date DESC, id DESC LIMIT 1), 0)),
  last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = 300 ORDER BY announced_date DESC, id DESC LIMIT 1),
  last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = 300 ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 300 AND slug = 'novella' AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 308 AND round_type = 'Series A' AND amount_usd = 16000000);

-- 2. Spines: the round is the $29M Series A-1; the $35M from Twelve is a non-dilutive debt facility, not counted.
--    https://www.calcalistech.com/ctechnews/article/h1civuyrge: "a $29 million Series A-1 round led by Oren Zeev's Zeev Ventures" ... "The company also secured a
--    $35 million non-dilutive growth financing facility from Twelve." (round_type stays "Series A"; the notes keep "Series A-1")
UPDATE funding_rounds SET amount_usd = 29000000, source_url = 'https://www.calcalistech.com/ctechnews/article/h1civuyrge',
  notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Series A-1 $29M as written in https://www.calcalistech.com/ctechnews/article/h1civuyrge; the $35M non-dilutive growth financing facility from Twelve is debt and is not counted. Earlier source: https://www.calcalistech.com/ctechnews/article/rq8lzbs4c ($64M package)'
WHERE id = 429 AND company_id = 461 AND round_type = 'Series A' AND amount_usd = 64000000;
UPDATE companies SET
  total_funding_usd = MAX((SELECT COALESCE(SUM(amount_usd), 0) FROM funding_rounds WHERE company_id = 461),
                          COALESCE((SELECT reported_total_usd FROM funding_rounds WHERE company_id = 461 AND reported_total_usd IS NOT NULL ORDER BY announced_date DESC, id DESC LIMIT 1), 0)),
  last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = 461 ORDER BY announced_date DESC, id DESC LIMIT 1),
  last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = 461 ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 461 AND slug = 'spines' AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 429 AND amount_usd = 29000000);

-- 3. Capitolis: the round is the $120M Series E at $1.9B; the rest of the $220M is debt, not a named round.
--    https://www.calcalistech.com/ctechnews/article/b1aq11vfime: "including a $120 million Series E equity round that values the company at $1.9 billion" ... "The round
--    also includes debt financing" (First Citizens Innovation Banking, Hercules Capital, Pinegrove Venture Partners)
UPDATE funding_rounds SET round_type = 'Series E', amount_usd = 120000000, source_url = 'https://www.calcalistech.com/ctechnews/article/b1aq11vfime',
  notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Series E $120M at $1.9B as written in https://www.calcalistech.com/ctechnews/article/b1aq11vfime; the rest of the $220M is debt financing, not a named round. Earlier source: https://news.google.com/rss/articles/CBMiakFVX3lxTE5OdTNGaWdqQUNhUXZRWEs4TU83eTU2ZGY2c0RTWGZCQVVJcEszOXpVS0dPd3lXQklyNVlXLU1oOVB1S2tFWHBSVU91WlNyR01PRDU2cDgxRUFDR0ZTemVqdzZMdTMzRlBoelE?oc=5 ($220M)'
WHERE id = 414 AND company_id = 438 AND round_type = 'Undisclosed' AND amount_usd = 220000000;
UPDATE companies SET
  total_funding_usd = MAX((SELECT COALESCE(SUM(amount_usd), 0) FROM funding_rounds WHERE company_id = 438),
                          COALESCE((SELECT reported_total_usd FROM funding_rounds WHERE company_id = 438 AND reported_total_usd IS NOT NULL ORDER BY announced_date DESC, id DESC LIMIT 1), 0)),
  last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = 438 ORDER BY announced_date DESC, id DESC LIMIT 1),
  last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = 438 ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 438 AND slug = 'capitolis' AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 414 AND round_type = 'Series E' AND amount_usd = 120000000);
UPDATE companies SET valuation_source = 'Series E round'
WHERE id = 438 AND slug = 'capitolis' AND latest_valuation_usd = 1900000000 AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 414 AND round_type = 'Series E');

-- 4. Act Security: the $60M is two rounds, both in the same article: $20M Seed and $40M Series A (same date and source).
--    https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/: "closed on a hefty $20 million seed funding round led by Team8 and Bessemer Venture Partners, with
--    participation from Caltech and Hetz Ventures" ... "$40 million Series A investment led by Notable Capital, with
--    participation from Startpoint Capital and SVCI." (Caltech is left out: another report spells it "Claltech".)
UPDATE funding_rounds SET round_type = 'Seed', amount_usd = 20000000,
  notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Split 19 Dec 2026: $20M Seed and $40M Series A, both written in https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/ (recorded earlier as one $60M round)'
WHERE id = 367 AND company_id = 378 AND round_type = 'Undisclosed' AND amount_usd = 60000000;
INSERT INTO funding_rounds (company_id, round_type, announced_date, amount_usd, source_url, notes, created_at)
SELECT 378, 'Series A', '2026-07-28', 40000000, 'https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/', 'Split 19 Dec 2026 from the $60M: Series A $40M as written in https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/', '2026-12-19T00:00:00.000Z'
WHERE EXISTS (SELECT 1 FROM funding_rounds WHERE id = 367 AND company_id = 378 AND round_type = 'Seed' AND amount_usd = 20000000)
  AND NOT EXISTS (SELECT 1 FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28');
UPDATE companies SET
  total_funding_usd = MAX((SELECT COALESCE(SUM(amount_usd), 0) FROM funding_rounds WHERE company_id = 378),
                          COALESCE((SELECT reported_total_usd FROM funding_rounds WHERE company_id = 378 AND reported_total_usd IS NOT NULL ORDER BY announced_date DESC, id DESC LIMIT 1), 0)),
  last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = 378 ORDER BY announced_date DESC, id DESC LIMIT 1),
  last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = 378 ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 378 AND slug = 'act-security' AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 367 AND round_type = 'Seed' AND amount_usd = 20000000);

-- 5. Investors named verbatim in each round's article (only on rounds that have no other investors yet)
-- Novella Series A $16M: https://www.calcalistech.com/ctechnews/article/bjo3aefyge and https://www.ynetnews.com/business/article/s1zk4sq1zg
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 1, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'brewer-lane-ventures' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'box-group' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'crystal-venture-partners' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'sv-angel' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'avid-ventures' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'verissimo-ventures' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 308, i.id, 0, 2, '["https://www.calcalistech.com/ctechnews/article/bjo3aefyge", "https://www.ynetnews.com/business/article/s1zk4sq1zg"]' FROM investors i WHERE i.slug = 'blank-ventures' AND 308 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 308 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('brewer-lane-ventures', 'box-group', 'crystal-venture-partners', 'sv-angel', 'avid-ventures', 'verissimo-ventures', 'blank-ventures')));
-- Spines Series A-1 $29M: https://www.calcalistech.com/ctechnews/article/h1civuyrge
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'zeev-ventures' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'aleph' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'nordstar' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'm-fund' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'liontree' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 429, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1civuyrge"]' FROM investors i WHERE i.slug = 'dan-senor' AND 429 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 429 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('zeev-ventures', 'aleph', 'nordstar', 'm-fund', 'liontree', 'dan-senor')));
-- Act Security Seed $20M: https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 367, i.id, 1, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'team8' AND 367 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'bessemer-venture-partners', 'hetz-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 367, i.id, 1, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'bessemer-venture-partners' AND 367 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'bessemer-venture-partners', 'hetz-ventures')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 367, i.id, 0, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'hetz-ventures' AND 367 IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 367 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'bessemer-venture-partners', 'hetz-ventures')));
-- Act Security Series A $40M: https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000), i.id, 1, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'notable-capital' AND (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'startpoint-capital', 'svci')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000), i.id, 0, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'startpoint-capital' AND (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'startpoint-capital', 'svci')));
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000), i.id, 0, 1, '["https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/"]' FROM investors i WHERE i.slug = 'svci' AND (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = (SELECT id FROM funding_rounds WHERE company_id = 378 AND round_type = 'Series A' AND announced_date = '2026-07-28' AND amount_usd = 40000000) AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'startpoint-capital', 'svci')));

-- 6. Scala Bio (556) and Scala Biodesign (274) are one company: scala-bio.com is titled "Scala Biodesign | protein
--    design software", and Scala Bio's own seed source is https://www.thesaasnews.com/news/scala-biodesign-raises-5-5-million-in-seed-round.
--    Keep 274 (news-event company, sourced rounds; round-backfill adds its Series A investors). Copy the website, logo,
--    careers page and Israel evidence from 556 where 274 has none; move jobs, portfolio links and news to 274; copy
--    TLV Partners (lead) from 556's seed round (965) onto 274's same seed round (592). 556's two rounds duplicate
--    274's two rounds (same stage, amount and month), so they stay on the hidden company and are no longer listed.
--    556 then gives up the website and careers page (so the jobs sync and the portfolio crawler use 274) and is hidden.
UPDATE companies SET
  website = (SELECT website FROM companies WHERE id = 556), domain = (SELECT domain FROM companies WHERE id = 556),
  logo_url = COALESCE(NULLIF(logo_url, ''), (SELECT logo_url FROM companies WHERE id = 556)),
  ats_provider = (SELECT ats_provider FROM companies WHERE id = 556), ats_board_token = (SELECT ats_board_token FROM companies WHERE id = 556),
  israel_evidence = COALESCE(israel_evidence, (SELECT israel_evidence FROM companies WHERE id = 556)),
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 274 AND slug = 'scala-biodesign' AND domain = '' AND ats_provider IS NULL
  AND EXISTS (SELECT 1 FROM companies WHERE id = 556 AND slug = 'scala-bio' AND domain = 'scala-bio.com' AND hidden_reason IS NULL);
UPDATE OR IGNORE job_postings SET company_id = 274 WHERE company_id = 556 AND EXISTS (SELECT 1 FROM companies WHERE id = 274 AND domain = 'scala-bio.com');
UPDATE OR IGNORE investor_portfolio SET company_id = 274 WHERE company_id = 556 AND EXISTS (SELECT 1 FROM companies WHERE id = 274 AND domain = 'scala-bio.com');
UPDATE news_signals SET matched_company_id = 274 WHERE matched_company_id = 556 AND EXISTS (SELECT 1 FROM companies WHERE id = 274 AND domain = 'scala-bio.com');
UPDATE company_events SET company_id = 274 WHERE company_id = 556 AND EXISTS (SELECT 1 FROM companies WHERE id = 274 AND domain = 'scala-bio.com');
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 592, ri.investor_id, ri.is_lead, 1, '["https://www.thesaasnews.com/news/scala-biodesign-raises-5-5-million-in-seed-round"]' FROM round_investors ri
WHERE ri.round_id = 965 AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 592 AND company_id = 274 AND round_type = 'Seed' AND amount_usd = 5500000)
  AND NOT EXISTS (SELECT 1 FROM round_investors x WHERE x.round_id = 592 AND x.investor_id = ri.investor_id);
UPDATE funding_rounds SET notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Investors from https://www.thesaasnews.com/news/scala-biodesign-raises-5-5-million-in-seed-round (same round, recorded under the duplicate Scala Bio)'
WHERE id = 592 AND company_id = 274 AND (notes IS NULL OR notes NOT LIKE '%thesaasnews%');
UPDATE companies SET website = '', domain = '', ats_provider = NULL, ats_board_token = NULL, careers_url = NULL,
  hidden_reason = 'duplicate of Scala Biodesign', updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 556 AND slug = 'scala-bio' AND hidden_reason IS NULL AND EXISTS (SELECT 1 FROM companies WHERE id = 274 AND domain = 'scala-bio.com');

-- 7. Parked domains (checked 19 Dec 2026).
--    Act Security: the logo is nameagents.com's (the domain was on a sale lander when the logo was read). act.security
--    now serves the company's own site ("Act Security: Remove Excess Access Across Your Cloud"), so the website stays;
--    the logo is cleared and the site marked unverified until the website check passes again.
UPDATE companies SET logo_url = NULL, website_status = 'unverified', updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 378 AND slug = 'act-security' AND logo_url = 'https://nameagents.com/favicon.svg';
--    Oversee: https://oversee.com/ is "Oversee.com is for sale. Buy it today!" on aftermarket.com. Website, logo and the
--    description read from that page are cleared; the company stays listed (Hanaco portfolio) as unverified.
UPDATE companies SET website = '', domain = '', logo_url = NULL, tagline = '', description = '', tagline_source = NULL,
  website_status = 'unverified', updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 875 AND slug = 'oversee' AND logo_url LIKE 'https://static.aftermarket.com/%';
