-- Backfill of 2026 rounds (19 Dec 2026): stages written in the round's articles, and investors named in the round's
-- own article, for rounds with none. Production ids, from the live site's public API on 19 Dec 2026. Every change
-- carries its source URL. Generated; see README.md.
-- Changes: 6 round types, 141 round-investor links on 33 rounds, 50 new investors.
-- Nothing is deleted. Every statement checks its row (id together with the company, the current type, or "no other
-- investors yet"), so it is safe to run twice.

-- A. Stages (funding_rounds.round_type; the words and the article go in notes)
-- Cyera $1000M 2026-12-16: "we have raised $1 billion in Series H funding at a $20 billion valuation" (Cyera announcement, 16 Dec 2026) https://www.cyera.com/blog/building-agentic-enterprise-security-brain
UPDATE funding_rounds SET round_type = 'Series H', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Series H" as written in https://www.cyera.com/blog/building-agentic-enterprise-security-brain' ELSE notes || ' · ' || 'Round type "Series H" as written in https://www.cyera.com/blog/building-agentic-enterprise-security-brain' END
WHERE id = 1005 AND company_id = 2 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 2 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 2 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 1005 THEN 'Series H round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 2 AND slug = 'cyera';

-- Irregular $200M 2026-12-15: "Irregular announced today that it has closed a $200 million Series B funding round at a valuation of $1.5 billion" https://www.ynetnews.com/business/article/bjbqvpcx7e
UPDATE funding_rounds SET round_type = 'Series B', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Series B funding" as written in https://www.ynetnews.com/business/article/bjbqvpcx7e' ELSE notes || ' · ' || 'Round type "Series B funding" as written in https://www.ynetnews.com/business/article/bjbqvpcx7e' END
WHERE id = 997 AND company_id = 990 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 990 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 990 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 997 THEN 'Series B round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 990 AND slug = 'irregular';

-- Antidote Health $200M 2026-12-03: "AI-Native Health Insurer Antidote Health Raises $200M Series B at $1.2B Valuation" https://en.wowtale.net/2026/12/06/236299/
UPDATE funding_rounds SET round_type = 'Series B', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Series B" as written in https://en.wowtale.net/2026/12/06/236299/' ELSE notes || ' · ' || 'Round type "Series B" as written in https://en.wowtale.net/2026/12/06/236299/' END
WHERE id = 449 AND company_id = 483 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 483 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 483 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 449 THEN 'Series B round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 483 AND slug = 'antidote-health';

-- Ora $75M 2026-12-02: "Ora Raises $75M Across Seed and Series A to Build an Agent-Ready Web" https://www.unite.ai/ora-raises-75m-across-seed-and-series-a-to-build-an-agent-ready-web/
UPDATE funding_rounds SET round_type = 'Seed + Series A', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Seed and Series A" as written in https://www.unite.ai/ora-raises-75m-across-seed-and-series-a-to-build-an-agent-ready-web/' ELSE notes || ' · ' || 'Round type "Seed and Series A" as written in https://www.unite.ai/ora-raises-75m-across-seed-and-series-a-to-build-an-agent-ready-web/' END
WHERE id = 447 AND company_id = 481 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 481 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 481 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 447 THEN 'Seed + Series A round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 481 AND slug = 'ora';

-- Upwind Security $400M 2026-10-28: "Upwind Closes $400 Million Series C at $3.8 Billion Valuation as Revenue Quadruples in 2026" https://www.globenewswire.com/news-release/2026/10/28/3390753/0/en/upwind-closes-400-million-series-c-at-3-8-billion-valuation-as-revenue-quadruples-in-2026.html
UPDATE funding_rounds SET round_type = 'Series C', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Series C" as written in https://www.globenewswire.com/news-release/2026/10/28/3390753/0/en/upwind-closes-400-million-series-c-at-3-8-billion-valuation-as-revenue-quadruples-in-2026.html' ELSE notes || ' · ' || 'Round type "Series C" as written in https://www.globenewswire.com/news-release/2026/10/28/3390753/0/en/upwind-closes-400-million-series-c-at-3-8-billion-valuation-as-revenue-quadruples-in-2026.html' END
WHERE id = 425 AND company_id = 5 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 5 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 5 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 425 THEN 'Series C round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 5 AND slug = 'upwind-security';

-- Horizon Trade $2M 2026-07-16: "Horizon Trade Raises $2M Pre-seed" https://thesaasnews.com/news/horizon-trade-raises-2m-pre-seed
UPDATE funding_rounds SET round_type = 'Pre-Seed', notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Round type "Pre-seed" as written in https://thesaasnews.com/news/horizon-trade-raises-2m-pre-seed' ELSE notes || ' · ' || 'Round type "Pre-seed" as written in https://thesaasnews.com/news/horizon-trade-raises-2m-pre-seed' END
WHERE id = 353 AND company_id = 363 AND round_type = 'Undisclosed';
UPDATE companies SET
  last_round_type = (SELECT fr.round_type FROM funding_rounds fr WHERE fr.company_id = 363 ORDER BY fr.announced_date DESC, fr.id DESC LIMIT 1),
  valuation_source = CASE WHEN valuation_source = 'Funding round' AND (SELECT fr.id FROM funding_rounds fr WHERE fr.company_id = 363 AND fr.post_money_valuation_usd IS NOT NULL ORDER BY fr.announced_date DESC LIMIT 1) = 353 THEN 'Pre-Seed round' ELSE valuation_source END,
  updated_at = '2026-12-19T00:00:00.000Z'
WHERE id = 363 AND slug = 'horizon-trade';

-- B. New investors (type from the name alone, as the pipeline does; "Unclassified" when the name does not say)
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'f-capital', 'F Capital', 'VC', '—', '["Quantum & DeepTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'f-capital');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'ida-venture-partners', 'IDA Venture Partners', 'VC', '—', '["Quantum & DeepTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'ida-venture-partners');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'q-fund', 'Q Fund', 'VC', '—', '["Quantum & DeepTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'q-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'castle-island-ventures', 'Castle Island Ventures', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'castle-island-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'new-york-life-ventures', 'New York Life Ventures', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'new-york-life-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'sbi-us-gateway-fund', 'SBI US Gateway Fund', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'sbi-us-gateway-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'u-i', 'U&I', 'Unclassified', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'u-i');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'velocity', 'Velocity', 'Unclassified', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'velocity');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'olivtree', 'OlivTree', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'olivtree');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'seth-merrin', 'Seth Merrin', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'seth-merrin');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'david-phelps', 'David Phelps', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'david-phelps');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'elah-fund', 'Elah Fund', 'VC', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'elah-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'rothschild-fund', 'Rothschild Fund', 'VC', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'rothschild-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'sadot-innovation', 'Sadot Innovation', 'Unclassified', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'sadot-innovation');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'tene-fund', 'Tene Fund', 'VC', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'tene-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'biobee', 'BioBee', 'Unclassified', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'biobee');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'gidulei-sade-dganim', 'Gidulei Sade Dganim', 'Unclassified', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'gidulei-sade-dganim');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'mishkey-hevel-aza-group', 'Mishkey Hevel Aza Group', 'Unclassified', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'mishkey-hevel-aza-group');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'israel-innovation-authority', 'Israel Innovation Authority', 'Unclassified', '—', '["Climate & Energy"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'israel-innovation-authority');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'ami-luttwak', 'Ami Luttwak', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'ami-luttwak');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'dig-ventures', 'DIG Ventures', 'VC', '—', '["Cloud & Infra"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'dig-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'mohari-ventures', 'Mohari Ventures', 'VC', '—', '["Other"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'mohari-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'human-capital', 'Human Capital', 'VC', '—', '["Other"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'human-capital');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'avigdor-willenz', 'Avigdor Willenz', 'Unclassified', '—', '["Other"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'avigdor-willenz');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'seedcamp', 'Seedcamp', 'Unclassified', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'seedcamp');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'factorial-capital', 'Factorial Capital', 'VC', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'factorial-capital');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'madrona', 'Madrona', 'Unclassified', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'madrona');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'pitango-healthtech', 'Pitango HealthTech', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'pitango-healthtech');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'bertelsmann-healthcare-investments', 'Bertelsmann Healthcare Investments', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'bertelsmann-healthcare-investments');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'gc-ventures', 'GC Ventures', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'gc-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'newhealth-ventures', 'NewHealth Ventures', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'newhealth-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'shoni-top-ventures', 'Shoni Top Ventures', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'shoni-top-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'esplanade-ventures', 'Esplanade Ventures', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'esplanade-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'svci', 'SVCI', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'svci');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'jefferies-family-office', 'Jefferies Family Office', 'Unclassified', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'jefferies-family-office');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'venture-israel', 'Venture Israel', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'venture-israel');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'clutch-capital', 'Clutch Capital', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'clutch-capital');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'bright-data', 'Bright Data', 'Unclassified', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'bright-data');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'afg-partners', 'AFG Partners', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'afg-partners');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'selva-ventures', 'Selva Ventures', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'selva-ventures');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'amplify-partners', 'Amplify Partners', 'VC', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'amplify-partners');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'thomas-seifert', 'Thomas Seifert', 'Unclassified', '—', '["FinTech"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'thomas-seifert');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'dnipro-vc', 'Dnipro VC', 'VC', '—', '["Cybersecurity"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'dnipro-vc');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'table-management', 'Table Management', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'table-management');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'ilex-medical', 'Ilex Medical', 'Unclassified', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'ilex-medical');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'louisiana-growth-fund', 'Louisiana Growth Fund', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'louisiana-growth-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'cancer-focus-fund', 'Cancer Focus Fund', 'VC', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'cancer-focus-fund');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'dan-adika', 'Dan Adika', 'Unclassified', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'dan-adika');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 'andrew-parker', 'Andrew Parker', 'Unclassified', '—', '["HealthTech & Bio"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 'andrew-parker');
INSERT INTO investors (slug, name, type, hq_country, focus_sectors, is_israeli_fund, israel_only)
SELECT 's-capital-vc', 'S Capital VC', 'VC', '—', '["AI & ML"]', 0, 0 WHERE NOT EXISTS (SELECT 1 FROM investors WHERE slug = 's-capital-vc');

-- C. Round investors: only on a round that has no investors other than this file's (the nightly may have added some)
-- QuamCore (round 975): https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 1, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'aleph'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'sentinel-global'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'viola-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'earth-beyond-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'rhodium'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'f-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'qbeat-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'ida-venture-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'surround-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'q-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'deep33'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'deep-insight'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 975, i.id, 0, 1, '["https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159"]' FROM investors i WHERE i.slug = 'aliya-capital-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 975 AND company_id = 899)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 975 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('aleph', 'sentinel-global', 'viola-ventures', 'earth-beyond-ventures', 'rhodium', 'f-capital', 'qbeat-ventures', 'ida-venture-partners', 'surround-ventures', 'q-fund', 'deep33', 'deep-insight', 'aliya-capital-partners')));

-- Q.security (round 440): https://www.ynetnews.com/business/article/rk2vncbkqx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 1, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'castle-island-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 0, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'new-york-life-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 0, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'coinbase-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 0, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'fin-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 0, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'sbi-us-gateway-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 440, i.id, 0, 1, '["https://www.ynetnews.com/business/article/rk2vncbkqx"]' FROM investors i WHERE i.slug = 'ground-up-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 440 AND company_id = 474)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 440 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('castle-island-ventures', 'new-york-life-ventures', 'coinbase-ventures', 'fin-capital', 'sbi-us-gateway-fund', 'ground-up-ventures')));

-- Plurai (round 434): https://www.ynetnews.com/business/article/bkhfcabame
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 434, i.id, 1, 1, '["https://www.ynetnews.com/business/article/bkhfcabame"]' FROM investors i WHERE i.slug = 'team8'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 434 AND company_id = 467)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 434 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'u-i', 'velocity', 'mercer-ventures', 'udi-mokady')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 434, i.id, 0, 1, '["https://www.ynetnews.com/business/article/bkhfcabame"]' FROM investors i WHERE i.slug = 'u-i'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 434 AND company_id = 467)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 434 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'u-i', 'velocity', 'mercer-ventures', 'udi-mokady')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 434, i.id, 0, 1, '["https://www.ynetnews.com/business/article/bkhfcabame"]' FROM investors i WHERE i.slug = 'velocity'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 434 AND company_id = 467)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 434 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'u-i', 'velocity', 'mercer-ventures', 'udi-mokady')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 434, i.id, 0, 1, '["https://www.ynetnews.com/business/article/bkhfcabame"]' FROM investors i WHERE i.slug = 'mercer-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 434 AND company_id = 467)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 434 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'u-i', 'velocity', 'mercer-ventures', 'udi-mokady')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 434, i.id, 0, 1, '["https://www.ynetnews.com/business/article/bkhfcabame"]' FROM investors i WHERE i.slug = 'udi-mokady'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 434 AND company_id = 467)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 434 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'u-i', 'velocity', 'mercer-ventures', 'udi-mokady')));

-- Modelyo (round 422): https://www.calcalistech.com/ctechnews/article/rju100ow2ml
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 422, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/rju100ow2ml"]' FROM investors i WHERE i.slug = 'olivtree'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 422 AND company_id = 451)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 422 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('olivtree', 'seth-merrin', 'david-phelps')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 422, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rju100ow2ml"]' FROM investors i WHERE i.slug = 'seth-merrin'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 422 AND company_id = 451)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 422 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('olivtree', 'seth-merrin', 'david-phelps')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 422, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rju100ow2ml"]' FROM investors i WHERE i.slug = 'david-phelps'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 422 AND company_id = 451)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 422 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('olivtree', 'seth-merrin', 'david-phelps')));

-- BloomX (round 420): https://www.calcalistech.com/ctechnews/article/ryfhzkrofx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'elah-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'rothschild-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'sadot-innovation'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'tene-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'ourcrowd'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'biobee'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'gidulei-sade-dganim'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'mishkey-hevel-aza-group'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 420, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryfhzkrofx"]' FROM investors i WHERE i.slug = 'israel-innovation-authority'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 420 AND company_id = 446)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 420 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'ourcrowd', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority')));

-- Rig Security (round 411): https://www.calcalistech.com/ctechnews/article/byxasxfcgl
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 411, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/byxasxfcgl"]' FROM investors i WHERE i.slug = 'ten-eleven-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 411 AND company_id = 435)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 411 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ten-eleven-ventures', 'brightmind-partners', 'crowdstrike-falcon-fund', 'ami-luttwak')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 411, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/byxasxfcgl"]' FROM investors i WHERE i.slug = 'brightmind-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 411 AND company_id = 435)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 411 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ten-eleven-ventures', 'brightmind-partners', 'crowdstrike-falcon-fund', 'ami-luttwak')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 411, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/byxasxfcgl"]' FROM investors i WHERE i.slug = 'crowdstrike-falcon-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 411 AND company_id = 435)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 411 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ten-eleven-ventures', 'brightmind-partners', 'crowdstrike-falcon-fund', 'ami-luttwak')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 411, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/byxasxfcgl"]' FROM investors i WHERE i.slug = 'ami-luttwak'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 411 AND company_id = 435)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 411 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ten-eleven-ventures', 'brightmind-partners', 'crowdstrike-falcon-fund', 'ami-luttwak')));

-- Keewano (round 402): https://www.calcalistech.com/ctechnews/article/rje2hh8kfx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 402, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/rje2hh8kfx"]' FROM investors i WHERE i.slug = 'hetz-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 402 AND company_id = 422)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 402 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'a16z-speedrun', 'remagine-ventures', 'dig-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 402, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rje2hh8kfx"]' FROM investors i WHERE i.slug = 'a16z-speedrun'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 402 AND company_id = 422)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 402 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'a16z-speedrun', 'remagine-ventures', 'dig-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 402, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rje2hh8kfx"]' FROM investors i WHERE i.slug = 'remagine-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 402 AND company_id = 422)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 402 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'a16z-speedrun', 'remagine-ventures', 'dig-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 402, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rje2hh8kfx"]' FROM investors i WHERE i.slug = 'dig-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 402 AND company_id = 422)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 402 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'a16z-speedrun', 'remagine-ventures', 'dig-ventures')));

-- Buildots (round 401): https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 1, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'o-g-venture-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'lightspeed-venture-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'intel-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'mohari-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'human-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'qumra-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'avigdor-willenz'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'viola-growth'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 401, i.id, 0, 1, '["https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html"]' FROM investors i WHERE i.slug = 'poalim-equity'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 401 AND company_id = 420)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 401 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('o-g-venture-partners', 'lightspeed-venture-partners', 'intel-capital', 'mohari-ventures', 'human-capital', 'qumra-capital', 'avigdor-willenz', 'viola-growth', 'poalim-equity')));

-- Catch (round 394): https://www.calcalistech.com/ctechnews/article/bjtzojrofg
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 394, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bjtzojrofg"]' FROM investors i WHERE i.slug = 'entr-e-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 394 AND company_id = 410)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 394 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('entr-e-capital', 'pitango', 'seedcamp', 'factorial-capital')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 394, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bjtzojrofg"]' FROM investors i WHERE i.slug = 'pitango'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 394 AND company_id = 410)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 394 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('entr-e-capital', 'pitango', 'seedcamp', 'factorial-capital')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 394, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjtzojrofg"]' FROM investors i WHERE i.slug = 'seedcamp'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 394 AND company_id = 410)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 394 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('entr-e-capital', 'pitango', 'seedcamp', 'factorial-capital')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 394, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjtzojrofg"]' FROM investors i WHERE i.slug = 'factorial-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 394 AND company_id = 410)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 394 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('entr-e-capital', 'pitango', 'seedcamp', 'factorial-capital')));

-- Particula (round 388): https://www.calcalistech.com/ctechnews/article/bkj3znn00ze
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 388, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bkj3znn00ze"]' FROM investors i WHERE i.slug = 'elah-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 388 AND company_id = 405)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 388 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'grove-ventures', 'flashpoint')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 388, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bkj3znn00ze"]' FROM investors i WHERE i.slug = 'grove-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 388 AND company_id = 405)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 388 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'grove-ventures', 'flashpoint')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 388, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bkj3znn00ze"]' FROM investors i WHERE i.slug = 'flashpoint'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 388 AND company_id = 405)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 388 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('elah-fund', 'grove-ventures', 'flashpoint')));

-- DataAgent (round 389): https://www.calcalistech.com/ctechnews/article/h1vdhnvoge
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 389, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/h1vdhnvoge"]' FROM investors i WHERE i.slug = 'mizmaa-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 389 AND company_id = 406)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 389 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('mizmaa-ventures', 'alicorn-venture-capital')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 389, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/h1vdhnvoge"]' FROM investors i WHERE i.slug = 'alicorn-venture-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 389 AND company_id = 406)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 389 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('mizmaa-ventures', 'alicorn-venture-capital')));

-- Faye (round 379): https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'madrona'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'brm'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'portage'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'f2-venture-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'viola-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 379, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx"]' FROM investors i WHERE i.slug = 'lumir-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 379 AND company_id = 393)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 379 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('madrona', 'brm', 'portage', 'f2-venture-capital', 'viola-ventures', 'lumir-ventures')));

-- QuantHealth (round 377): https://www.calcalistech.com/ctechnews/article/skzri8y8zl
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'qumra-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'pitango-healthtech'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'sanofi-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'artofin-venture-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'bertelsmann-healthcare-investments'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'gc-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'newhealth-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'shoni-top-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 377, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/skzri8y8zl"]' FROM investors i WHERE i.slug = 'esplanade-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 377 AND company_id = 391)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 377 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('qumra-capital', 'pitango-healthtech', 'sanofi-ventures', 'artofin-venture-capital', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures')));

-- Beacon Security (round 354): https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 354, i.id, 1, 1, '["https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze"]' FROM investors i WHERE i.slug = 'notable-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 354 AND company_id = 364)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 354 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'holly-ventures', 'alphadrive-ventures', 'svci', 'jefferies-family-office')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 354, i.id, 0, 1, '["https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze"]' FROM investors i WHERE i.slug = 'holly-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 354 AND company_id = 364)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 354 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'holly-ventures', 'alphadrive-ventures', 'svci', 'jefferies-family-office')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 354, i.id, 0, 1, '["https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze"]' FROM investors i WHERE i.slug = 'alphadrive-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 354 AND company_id = 364)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 354 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'holly-ventures', 'alphadrive-ventures', 'svci', 'jefferies-family-office')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 354, i.id, 0, 1, '["https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze"]' FROM investors i WHERE i.slug = 'svci'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 354 AND company_id = 364)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 354 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'holly-ventures', 'alphadrive-ventures', 'svci', 'jefferies-family-office')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 354, i.id, 0, 1, '["https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze"]' FROM investors i WHERE i.slug = 'jefferies-family-office'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 354 AND company_id = 364)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 354 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('notable-capital', 'holly-ventures', 'alphadrive-ventures', 'svci', 'jefferies-family-office')));

-- Tangos AI (round 346): https://www.ynetnews.com/business/article/r1ip5t5xml
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 1, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'red-dot-capital-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'leaders-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'clarim'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'venture-israel'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'signalfire'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'clutch-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'selah-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 346, i.id, 0, 1, '["https://www.ynetnews.com/business/article/r1ip5t5xml"]' FROM investors i WHERE i.slug = 'bright-data'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 346 AND company_id = 355)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 346 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('red-dot-capital-partners', 'leaders-fund', 'clarim', 'venture-israel', 'signalfire', 'clutch-capital', 'selah-ventures', 'bright-data')));

-- Baz (round 343): https://www.calcalistech.com/ctechnews/article/cl8og4qtn
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 343, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/cl8og4qtn"]' FROM investors i WHERE i.slug = 'battery-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 343 AND company_id = 348)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 343 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('battery-ventures', 'boldstart-ventures', 'afg-partners', 'disruptive-vc')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 343, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/cl8og4qtn"]' FROM investors i WHERE i.slug = 'boldstart-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 343 AND company_id = 348)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 343 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('battery-ventures', 'boldstart-ventures', 'afg-partners', 'disruptive-vc')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 343, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/cl8og4qtn"]' FROM investors i WHERE i.slug = 'afg-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 343 AND company_id = 348)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 343 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('battery-ventures', 'boldstart-ventures', 'afg-partners', 'disruptive-vc')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 343, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/cl8og4qtn"]' FROM investors i WHERE i.slug = 'disruptive-vc'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 343 AND company_id = 348)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 343 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('battery-ventures', 'boldstart-ventures', 'afg-partners', 'disruptive-vc')));

-- Kimba (round 338): https://athletechnews.com/kimba-raises-6-5-million-ai-powered-scent-therapy-sleep/
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 338, i.id, 1, 1, '["https://athletechnews.com/kimba-raises-6-5-million-ai-powered-scent-therapy-sleep/"]' FROM investors i WHERE i.slug = 'selva-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 338 AND company_id = 342)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 338 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('selva-ventures')));

-- Willow (round 326): https://www.calcalistech.com/ctechnews/article/bj9iwj1zge
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 326, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bj9iwj1zge"]' FROM investors i WHERE i.slug = 'hetz-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 326 AND company_id = 328)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 326 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures')));

-- Arito (round 315): https://www.calcalistech.com/ctechnews/article/ryxfj4okfe
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 315, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/ryxfj4okfe"]' FROM investors i WHERE i.slug = 'amplify-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 315 AND company_id = 311)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 315 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('amplify-partners', 'thomas-seifert')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 315, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/ryxfj4okfe"]' FROM investors i WHERE i.slug = 'thomas-seifert'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 315 AND company_id = 311)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 315 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('amplify-partners', 'thomas-seifert')));

-- Viewz (round 313): https://www.calcalistech.com/ctechnews/article/skmvw2fjgg
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 313, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/skmvw2fjgg"]' FROM investors i WHERE i.slug = 'ibex-investors'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 313 AND company_id = 307)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 313 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ibex-investors', 'flint-capital')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 313, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/skmvw2fjgg"]' FROM investors i WHERE i.slug = 'flint-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 313 AND company_id = 307)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 313 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ibex-investors', 'flint-capital')));

-- Frame (round 306): https://www.calcalistech.com/ctechnews/article/s1idmmtabx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 306, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/s1idmmtabx"]' FROM investors i WHERE i.slug = 'index-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 306 AND company_id = 297)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 306 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('index-ventures', 'team8', 'picture-capital', 'assaf-rappaport', 'elad-gil')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 306, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/s1idmmtabx"]' FROM investors i WHERE i.slug = 'team8'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 306 AND company_id = 297)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 306 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('index-ventures', 'team8', 'picture-capital', 'assaf-rappaport', 'elad-gil')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 306, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/s1idmmtabx"]' FROM investors i WHERE i.slug = 'picture-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 306 AND company_id = 297)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 306 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('index-ventures', 'team8', 'picture-capital', 'assaf-rappaport', 'elad-gil')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 306, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/s1idmmtabx"]' FROM investors i WHERE i.slug = 'assaf-rappaport'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 306 AND company_id = 297)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 306 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('index-ventures', 'team8', 'picture-capital', 'assaf-rappaport', 'elad-gil')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 306, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/s1idmmtabx"]' FROM investors i WHERE i.slug = 'elad-gil'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 306 AND company_id = 297)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 306 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('index-ventures', 'team8', 'picture-capital', 'assaf-rappaport', 'elad-gil')));

-- Scala Biodesign (round 292): https://www.calcalistech.com/ctechnews/article/hy9jo7fs11l
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 292, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/hy9jo7fs11l"]' FROM investors i WHERE i.slug = 'grove-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 292 AND company_id = 274)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 292 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('grove-ventures', 'tlv-partners', 'deep-insight')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 292, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/hy9jo7fs11l"]' FROM investors i WHERE i.slug = 'tlv-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 292 AND company_id = 274)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 292 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('grove-ventures', 'tlv-partners', 'deep-insight')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 292, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/hy9jo7fs11l"]' FROM investors i WHERE i.slug = 'deep-insight'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 292 AND company_id = 274)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 292 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('grove-ventures', 'tlv-partners', 'deep-insight')));

-- Onit (round 284): https://www.calcalistech.com/ctechnews/article/rkotvmeo11l
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 284, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/rkotvmeo11l"]' FROM investors i WHERE i.slug = 'hetz-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 284 AND company_id = 267)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 284 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'brightmind-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 284, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/rkotvmeo11l"]' FROM investors i WHERE i.slug = 'brightmind-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 284 AND company_id = 267)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 284 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('hetz-ventures', 'brightmind-partners')));

-- Raven (round 279): https://www.ynetnews.com/business/article/skmtnlf5zl
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 1, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'norwest'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 1, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'elron-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'redseed'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'upwest'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'sentinelone'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'jibe-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'dnipro-vc'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 279, i.id, 0, 1, '["https://www.ynetnews.com/business/article/skmtnlf5zl"]' FROM investors i WHERE i.slug = 'cyberfuture'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 279 AND company_id = 262)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 279 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('norwest', 'elron-ventures', 'redseed', 'upwest', 'sentinelone', 'jibe-ventures', 'dnipro-vc', 'cyberfuture')));

-- Carefam (round 276): https://www.calcalistech.com/ctechnews/article/h1hd004eq11g
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 276, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/h1hd004eq11g"]' FROM investors i WHERE i.slug = 'pitango-healthtech'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 276 AND company_id = 259)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 276 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('pitango-healthtech')));

-- Cylake (round 271): https://www.calcalistech.com/ctechnews/article/r1ev1gvkbg
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 271, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/r1ev1gvkbg"]' FROM investors i WHERE i.slug = 'greylock-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 271 AND company_id = 254)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 271 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('greylock-partners')));

-- Dimer Health (round 709): https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 709, i.id, 1, 1, '["https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/"]' FROM investors i WHERE i.slug = 'team8'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 709 AND company_id = 517)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 709 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'table-management', 'silvercircle', 'techaviv')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 709, i.id, 1, 1, '["https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/"]' FROM investors i WHERE i.slug = 'table-management'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 709 AND company_id = 517)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 709 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'table-management', 'silvercircle', 'techaviv')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 709, i.id, 0, 1, '["https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/"]' FROM investors i WHERE i.slug = 'silvercircle'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 709 AND company_id = 517)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 709 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'table-management', 'silvercircle', 'techaviv')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 709, i.id, 0, 1, '["https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/"]' FROM investors i WHERE i.slug = 'techaviv'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 709 AND company_id = 517)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 709 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8', 'table-management', 'silvercircle', 'techaviv')));

-- Starget (round 258): https://www.calcalistech.com/ctechnews/article/s1bzrqmd11l
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 258, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/s1bzrqmd11l"]' FROM investors i WHERE i.slug = 'ilex-medical'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 258 AND company_id = 237)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 258 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ilex-medical', 'louisiana-growth-fund', 'cancer-focus-fund')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 258, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/s1bzrqmd11l"]' FROM investors i WHERE i.slug = 'louisiana-growth-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 258 AND company_id = 237)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 258 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ilex-medical', 'louisiana-growth-fund', 'cancer-focus-fund')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 258, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/s1bzrqmd11l"]' FROM investors i WHERE i.slug = 'cancer-focus-fund'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 258 AND company_id = 237)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 258 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('ilex-medical', 'louisiana-growth-fund', 'cancer-focus-fund')));

-- Take2 (round 257): https://www.calcalistech.com/ctechnews/article/h1mikwipbg
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 257, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/h1mikwipbg"]' FROM investors i WHERE i.slug = 'human-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 257 AND company_id = 232)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 257 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('human-capital', 'bertelsmann-healthcare-investments', 'reach-capital', 'sempervirens', 'honeystone-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 257, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1mikwipbg"]' FROM investors i WHERE i.slug = 'bertelsmann-healthcare-investments'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 257 AND company_id = 232)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 257 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('human-capital', 'bertelsmann-healthcare-investments', 'reach-capital', 'sempervirens', 'honeystone-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 257, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1mikwipbg"]' FROM investors i WHERE i.slug = 'reach-capital'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 257 AND company_id = 232)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 257 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('human-capital', 'bertelsmann-healthcare-investments', 'reach-capital', 'sempervirens', 'honeystone-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 257, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1mikwipbg"]' FROM investors i WHERE i.slug = 'sempervirens'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 257 AND company_id = 232)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 257 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('human-capital', 'bertelsmann-healthcare-investments', 'reach-capital', 'sempervirens', 'honeystone-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 257, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/h1mikwipbg"]' FROM investors i WHERE i.slug = 'honeystone-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 257 AND company_id = 232)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 257 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('human-capital', 'bertelsmann-healthcare-investments', 'reach-capital', 'sempervirens', 'honeystone-ventures')));

-- Dono (round 252): https://www.calcalistech.com/ctechnews/article/rktf00duvzg
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 252, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/rktf00duvzg"]' FROM investors i WHERE i.slug = 'link-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 252 AND company_id = 226)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 252 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('link-ventures', 'lool-ventures', 'alumni-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 252, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rktf00duvzg"]' FROM investors i WHERE i.slug = 'lool-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 252 AND company_id = 226)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 252 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('link-ventures', 'lool-ventures', 'alumni-ventures')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 252, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/rktf00duvzg"]' FROM investors i WHERE i.slug = 'alumni-ventures'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 252 AND company_id = 226)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 252 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('link-ventures', 'lool-ventures', 'alumni-ventures')));

-- Lema (round 248): https://www.calcalistech.com/ctechnews/article/syk3dddpzx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 248, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/syk3dddpzx"]' FROM investors i WHERE i.slug = 'team8'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 248 AND company_id = 222)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 248 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('team8')));

-- CareBestie (round 230): https://www.calcalistech.com/ctechnews/article/bk77ickuzx
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 230, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/bk77ickuzx"]' FROM investors i WHERE i.slug = 'tlv-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 230 AND company_id = 201)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 230 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('tlv-partners', 'dan-adika', 'andrew-parker')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 230, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bk77ickuzx"]' FROM investors i WHERE i.slug = 'dan-adika'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 230 AND company_id = 201)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 230 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('tlv-partners', 'dan-adika', 'andrew-parker')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 230, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/bk77ickuzx"]' FROM investors i WHERE i.slug = 'andrew-parker'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 230 AND company_id = 201)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 230 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('tlv-partners', 'dan-adika', 'andrew-parker')));

-- Legato (round 226): https://www.calcalistech.com/ctechnews/article/symx3m6s11x
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 226, i.id, 1, 1, '["https://www.calcalistech.com/ctechnews/article/symx3m6s11x"]' FROM investors i WHERE i.slug = 's-capital-vc'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 226 AND company_id = 196)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 226 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('s-capital-vc', 'cerca-partners')));
INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 226, i.id, 0, 1, '["https://www.calcalistech.com/ctechnews/article/symx3m6s11x"]' FROM investors i WHERE i.slug = 'cerca-partners'
  AND EXISTS (SELECT 1 FROM funding_rounds WHERE id = 226 AND company_id = 196)
  AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.round_id = 226 AND ri.investor_id NOT IN (SELECT id FROM investors WHERE slug IN ('s-capital-vc', 'cerca-partners')));

