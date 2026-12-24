-- Origin check of the 8 hidden companies (24 Dec 2026), from text already published and stored; no searches.
-- Nothing is deleted. Each statement checks the company's slug and current hidden_reason, so a second run changes nothing.
-- hidden_reason is cleared only where a quoted source states the Israeli origin next to the company's name.

-- 1. Terra Security: Israeli, visible. Its exit (Palo Alto Networks) is a real startup exit.
--    https://www.calcalistech.com/ctechnews/article/cn64e4wv6 (CTech, 23 Dec 2026, headline):
--    "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million"
UPDATE companies SET hidden_reason = NULL,
  israel_evidence = 'Israeli origin: "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million" (https://www.calcalistech.com/ctechnews/article/cn64e4wv6)',
  updated_at = '2026-12-24T00:00:00.000Z'
WHERE slug = 'terra-security' AND hidden_reason = 'pending review: Israeli origin not stated in the source'
  AND EXISTS (SELECT 1 FROM acquisitions a WHERE a.target_company_id = companies.id AND lower(a.acquirer_name) LIKE '%palo alto%');

-- 2. אירגיולר is Irregular written in Hebrew: the Globes article (https://www.globes.co.il/news/article.aspx?did=1001567524)
--    reports Irregular's $200M round of 15 Dec ("אירגיולר מגייסת 200 מיליון דולר"), already stored on Irregular (round 997).
--    Move what hangs on the Hebrew company to Irregular, keep its duplicate round on it (hidden companies' rounds are not
--    listed), add the Globes article to Irregular's round notes, and hide it as a duplicate.
UPDATE OR IGNORE job_postings SET company_id = (SELECT id FROM companies WHERE slug = 'irregular')
WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%')
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'irregular' AND hidden_reason IS NULL);
UPDATE OR IGNORE investor_portfolio SET company_id = (SELECT id FROM companies WHERE slug = 'irregular')
WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%')
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'irregular' AND hidden_reason IS NULL);
UPDATE news_signals SET matched_company_id = (SELECT id FROM companies WHERE slug = 'irregular')
WHERE matched_company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%')
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'irregular' AND hidden_reason IS NULL);
UPDATE company_events SET company_id = (SELECT id FROM companies WHERE slug = 'irregular')
WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%')
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'irregular' AND hidden_reason IS NULL);
UPDATE funding_rounds SET notes = COALESCE(NULLIF(notes, '') || ' · ', '') || 'Also reported by Globes (Hebrew, as "אירגיולר"): https://www.globes.co.il/news/article.aspx?did=1001567524'
WHERE id = 997 AND company_id = (SELECT id FROM companies WHERE slug = 'irregular') AND (notes IS NULL OR notes NOT LIKE '%did=1001567524%')
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason LIKE 'pending review:%');
UPDATE companies SET hidden_reason = 'duplicate of Irregular', updated_at = '2026-12-24T00:00:00.000Z'
WHERE slug = 'company-1797366121051' AND name = 'אירגיולר' AND hidden_reason = 'pending review: Israeli origin not stated in the source'
  AND EXISTS (SELECT 1 FROM companies WHERE slug = 'irregular' AND hidden_reason IS NULL);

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

-- nGrid: unchanged (still pending). Its article says "The Israeli startup developing an AI-driven virtual power plant has
-- completed its second funding round" in a sub-headline that does not name it. Left for a person to decide (README).
