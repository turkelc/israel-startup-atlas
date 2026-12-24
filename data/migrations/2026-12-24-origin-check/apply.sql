-- Origin check of the 8 hidden companies (24 Dec 2026), from text already published and stored; no searches.
-- Nothing is deleted. Each statement checks the company's slug and current hidden_reason, so a second run changes nothing.
-- hidden_reason is cleared only where a quoted source states the Israeli origin next to the company's name.

-- 1. Terra Security (1014).
--  a. Company 562 is Palo Alto Networks (the buyer; hidden as not Israeli), not another Terra. Its Terra headlines
--     ("Palo Alto Networks acquires Terra Security", "... to buy AI pentesting startup Terra": 20897, 20899, 20218 and any
--     other Terra headline matched to it) go to Terra Security.
UPDATE news_signals SET matched_company_id = (SELECT id FROM companies WHERE id = 1014 AND slug = 'terra-security')
WHERE matched_company_id = (SELECT id FROM companies WHERE id = 562 AND slug = 'palo-alto-networks') AND (title LIKE '%Terra%' OR summary LIKE '%Terra%') AND (SELECT id FROM companies WHERE id = 1014 AND slug = 'terra-security') IS NOT NULL;
--  b. One exit, not two: 206 (Palo Alto Networks, $500M, Investing.com) is kept with the buyer's full name; 207 (Palo
--     Alto, $550M, CTech) adds its URLs to 206's other_sources. Price: the stored sources disagree (Investing.com and
--     Globes $500M, CTech $550M); the exits table has no note column, so 206 keeps $500M, the figure most sources give.
UPDATE acquisitions SET acquirer_name = 'Palo Alto Networks', price_usd = 500000000,
  other_sources = (SELECT json_group_array(u) FROM (
      SELECT value AS u FROM json_each(COALESCE((SELECT other_sources FROM acquisitions WHERE id = 206), '[]'))
      UNION SELECT source_url FROM acquisitions WHERE id = 207
      UNION SELECT value FROM json_each(COALESCE((SELECT other_sources FROM acquisitions WHERE id = 207), '[]'))
    ) WHERE u IS NOT NULL AND u <> COALESCE((SELECT source_url FROM acquisitions WHERE id = 206), ''))
WHERE id = 206 AND target_company_id = (SELECT id FROM companies WHERE id = 1014 AND slug = 'terra-security') AND EXISTS (SELECT 1 FROM acquisitions WHERE id = 207 AND target_company_id = (SELECT id FROM companies WHERE id = 1014 AND slug = 'terra-security'));
--     207 is kept in the table (no deletes) but taken off the company: an exit with no company is not listed or counted.
UPDATE acquisitions SET target_company_id = NULL, summary = 'Duplicate of exit 206 (same deal, merged 24 Dec 2026): ' || COALESCE(summary, '')
WHERE id = 207 AND target_company_id = (SELECT id FROM companies WHERE id = 1014 AND slug = 'terra-security')
  AND EXISTS (SELECT 1 FROM acquisitions a, json_each(COALESCE(a.other_sources, '[]')) j WHERE a.id = 206 AND j.value = acquisitions.source_url);
--  c. Visible with the CTech quote, and its derived fields from the one exit left (as recomputeCompany does).
--     https://www.calcalistech.com/ctechnews/article/cn64e4wv6 (CTech, 23 Dec 2026, headline):
--     "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million"
UPDATE companies SET hidden_reason = NULL,
  israel_evidence = 'Israeli origin: "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million" (https://www.calcalistech.com/ctechnews/article/cn64e4wv6)',
  updated_at = '2026-12-24T00:00:00.000Z'
WHERE id = 1014 AND slug = 'terra-security' AND hidden_reason = 'pending review: Israeli origin not stated in the source'
  AND EXISTS (SELECT 1 FROM acquisitions a WHERE a.target_company_id = companies.id AND lower(a.acquirer_name) LIKE '%palo alto%');
UPDATE companies SET status = 'Acquired', is_unicorn = 0,
  latest_valuation_usd = (SELECT price_usd FROM acquisitions WHERE target_company_id = companies.id ORDER BY announced_date DESC, id DESC LIMIT 1),
  valuation_date = (SELECT announced_date FROM acquisitions WHERE target_company_id = companies.id ORDER BY announced_date DESC, id DESC LIMIT 1),
  valuation_source = 'Acquisition by ' || (SELECT acquirer_name FROM acquisitions WHERE target_company_id = companies.id ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-24T00:00:00.000Z'
WHERE id = 1014 AND slug = 'terra-security' AND (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = companies.id) = 1
  AND NOT EXISTS (SELECT 1 FROM funding_rounds r WHERE r.company_id = companies.id AND r.post_money_valuation_usd IS NOT NULL AND r.announced_date > (SELECT announced_date FROM acquisitions WHERE target_company_id = companies.id));

-- 2. אירגיולר (989) is Irregular (990) written in Hebrew: the Globes article (https://www.globes.co.il/news/article.aspx?did=1001567524)
--    reports Irregular's $200M round of 15 Dec ("אירגיולר מגייסת 200 מיליון דולר"), already stored on Irregular (round 997).
--    Rounds only the duplicate has (1006: Seed + Series A, 2025-09, $80M) move to Irregular with their investors and
--    sources; a round Irregular already has (same month, amount within 10%) stays on the hidden duplicate. Jobs, portfolio
--    links, news and events move; the Globes article is added to round 997's notes; then the duplicate is hidden.
UPDATE funding_rounds SET company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL)
WHERE company_id = (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM funding_rounds k WHERE k.company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL)
    AND substr(k.announced_date, 1, 7) = substr(funding_rounds.announced_date, 1, 7)
    AND (k.amount_usd = funding_rounds.amount_usd OR abs(k.amount_usd - funding_rounds.amount_usd) <= 0.1 * k.amount_usd));
UPDATE OR IGNORE job_postings SET company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) WHERE company_id = (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL;
UPDATE OR IGNORE investor_portfolio SET company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) WHERE company_id = (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL;
UPDATE news_signals SET matched_company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) WHERE matched_company_id = (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL;
UPDATE company_events SET company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) WHERE company_id = (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL;
UPDATE funding_rounds SET notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Also reported by Globes (Hebrew, as "אירגיולר"): https://www.globes.co.il/news/article.aspx?did=1001567524'
WHERE id = 997 AND company_id = (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) AND (notes IS NULL OR notes NOT LIKE '%did=1001567524%') AND (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') IS NOT NULL;
--    Irregular's derived fields with the moved round (as recomputeCompany does): total = max(sum of rounds, reported total).
UPDATE companies SET
  total_funding_usd = MAX((SELECT COALESCE(SUM(amount_usd), 0) FROM funding_rounds WHERE company_id = 990),
                          COALESCE((SELECT reported_total_usd FROM funding_rounds WHERE company_id = 990 AND reported_total_usd IS NOT NULL ORDER BY announced_date DESC, id DESC LIMIT 1), 0)),
  last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = 990 ORDER BY announced_date DESC, id DESC LIMIT 1),
  last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = 990 ORDER BY announced_date DESC, id DESC LIMIT 1),
  updated_at = '2026-12-24T00:00:00.000Z'
WHERE id = 990 AND slug = 'irregular' AND (SELECT id FROM companies WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%') IS NOT NULL;
UPDATE companies SET hidden_reason = 'duplicate of Irregular', updated_at = '2026-12-24T00:00:00.000Z'
WHERE id = 989 AND slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason = 'pending review: Israeli origin not stated in the source' AND (SELECT id FROM companies WHERE id = 990 AND slug = 'irregular' AND hidden_reason IS NULL) IS NOT NULL;

-- 3. Cellebrite, Enlight, TAT Technologies, Sela: public or established companies whose only stored "deal" is their own
--    purchase of another company, recorded as if they were bought. Not a startup event: they stay hidden, with this
--    reason, and leave the origin list. Only when they have no rounds and do have such an exit (see preview.sql 2-3).
--    Cellebrite  https://businessnewsthisweek.com/business/cellebrite-acquires-leading-web-intelligence-firm-vetric/ "Cellebrite Acquires Leading Web Intelligence Firm Vetric"
--    Enlight     https://en.globes.co.il/en/article-enlight-acquires-german-renewables-developer-for-370m-1001567916 "Enlight acquires German renewables developer for €370m"
--    TAT         https://www.calcalistech.com/ctechnews/article/mko7g1mlo "TAT Technologies to acquire U.S. aircraft maintenance business for $264 million"
--    Sela        https://app.dealroom.co/news/note/israel-s-sela-buys-google-cloud-partner-revolgy-in-first-european-deal "Israel's Sela buys Google Cloud partner Revolgy in first European deal"
UPDATE companies SET hidden_reason = 'not a startup event: the company is the buyer in its only deal', updated_at = '2026-12-24T00:00:00.000Z'
WHERE slug IN ('cellebrite', 'enlight', 'tat-technologies', 'sela') AND hidden_reason = 'pending review: Israeli origin not stated in the source'
  AND NOT EXISTS (SELECT 1 FROM funding_rounds r WHERE r.company_id = companies.id)
  AND EXISTS (SELECT 1 FROM acquisitions a WHERE a.target_company_id = companies.id);

-- 4. CMG: not Israeli. https://www.israeldefense.co.il/en/node/73776: "American startup Critical Materials Group (CMG)
--    secured the funds in a seed round" ... "The company was founded in Texas in 2025". Stays hidden, leaves the origin list.
UPDATE companies SET hidden_reason = 'not an Israeli company: "American startup Critical Materials Group (CMG)" (https://www.israeldefense.co.il/en/node/73776)',
  updated_at = '2026-12-24T00:00:00.000Z'
WHERE slug = 'cmg' AND hidden_reason = 'pending review: Israeli origin not stated in the source';

-- 5. Vetric: news matched to 956 and 1002 (vetric, visible, exit 193 by Cellebrite). Production company 956 could not be
--    read here (hidden). One of the two blocks below applies, never both:
--  A. 956 is another "Vetric": merged into 1002, the visible one, when 1002 has at least as much history (rounds, exits,
--     jobs, news). Its news, jobs, portfolio links and events move; rounds and exits 1002 does not have move; an exit
--     within 30 days of 1002's is the same sale, so its URL joins exit 193's other_sources and the row stays on 956;
--     956 is hidden as "duplicate of Vetric".
UPDATE news_signals SET matched_company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') WHERE matched_company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002));
UPDATE OR IGNORE job_postings SET company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') WHERE company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002));
UPDATE OR IGNORE investor_portfolio SET company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') WHERE company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002));
UPDATE company_events SET company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') WHERE company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002));
UPDATE funding_rounds SET company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric')
WHERE company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002))
  AND NOT EXISTS (SELECT 1 FROM funding_rounds k WHERE k.company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') AND substr(k.announced_date, 1, 7) = substr(funding_rounds.announced_date, 1, 7));
UPDATE acquisitions SET other_sources = (SELECT json_group_array(u) FROM (
      SELECT value AS u FROM json_each(COALESCE((SELECT other_sources FROM acquisitions WHERE id = 193), '[]'))
      UNION SELECT a.source_url FROM acquisitions a WHERE a.target_company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND abs(julianday(a.announced_date) - julianday((SELECT announced_date FROM acquisitions WHERE id = 193))) <= 30
    ) WHERE u IS NOT NULL AND u <> COALESCE((SELECT source_url FROM acquisitions WHERE id = 193), ''))
WHERE id = 193 AND target_company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002))
  AND EXISTS (SELECT 1 FROM acquisitions a WHERE a.target_company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND abs(julianday(a.announced_date) - julianday(acquisitions.announced_date)) <= 30);
UPDATE acquisitions SET target_company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric')
WHERE target_company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%') AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002))
  AND NOT EXISTS (SELECT 1 FROM acquisitions k WHERE k.target_company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') AND abs(julianday(k.announced_date) - julianday(acquisitions.announced_date)) <= 30);
UPDATE companies SET hidden_reason = 'duplicate of Vetric', updated_at = '2026-12-24T00:00:00.000Z'
WHERE id = 956 AND lower(trim(name)) = 'vetric' AND COALESCE(hidden_reason, '') NOT LIKE 'duplicate of%' AND (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') IS NOT NULL
  AND ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 956) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 956) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 956) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 956)) <= ((SELECT COUNT(*) FROM funding_rounds WHERE company_id = 1002) + (SELECT COUNT(*) FROM acquisitions WHERE target_company_id = 1002) + (SELECT COUNT(*) FROM job_postings WHERE company_id = 1002) + (SELECT COUNT(*) FROM news_signals WHERE matched_company_id = 1002));
--  B. 956 is a different company: only the headlines about Vetric (its name in Latin or Hebrew letters, and not 956's own
--     name) go to 1002.
UPDATE news_signals SET matched_company_id = (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric')
WHERE matched_company_id = (SELECT id FROM companies WHERE id = 956 AND lower(trim(name)) <> 'vetric') AND (SELECT id FROM companies WHERE id = 1002 AND slug = 'vetric') IS NOT NULL
  AND (title LIKE '%Vetric%' OR title LIKE '%וטריק%' OR summary LIKE '%Vetric%')
  AND instr(lower(title), lower((SELECT name FROM companies WHERE id = 956))) = 0;

-- nGrid: unchanged (still pending). Its article says "The Israeli startup developing an AI-driven virtual power plant has
-- completed its second funding round" in a sub-headline that does not name it. Left for a person to decide (README).
