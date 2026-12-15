-- OnFire: PROPOSAL, not part of cleanup.sql. Run only after Cem approves it.
-- Source checked: TechCrunch, 27 Oct 2025 (https://techcrunch.com/2025/10/27/israeli-intelligence-vets-raise-20m-to-track-developer-buying-signals/):
--   "coming out of stealth with $20 million in funding" ... "This includes a fresh $14 million Series A co-led by
--   Israeli VC firms Grove Ventures and TLV Partners." IN Venture and LeumiTech 77 "also participated".
-- So #728 "Seed $20M" is the company's total, stored as a round; #964 "Series A $14M" is the real round. The other
-- $6M is not tied to any round in the source, so no round is created for it (nothing is guessed).
-- Result: #964 keeps the round and gets reported_total_usd = $20M (the source's total) and #728's sources;
-- #728 is deleted; OnFire's total funding stays $20M (the reported total), last round Series A.
-- Safe to run twice: every statement is guarded; after the delete the guard is false.

INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 964, ri.investor_id, ri.is_lead, ri.source_count, ri.source_urls FROM round_investors ri
WHERE ri.round_id = 728 AND ri.investor_id NOT IN (SELECT investor_id FROM round_investors WHERE round_id = 964)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 728 AND gc.slug = 'onfire' AND g.round_type = 'Seed' AND g.amount_usd = 20000000)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 964 AND gc.slug = 'onfire' AND g.round_type = 'Series A' AND g.amount_usd = 14000000);

-- #728's own source and its second sources become sources of #964 (each once, never #964's own source)
UPDATE funding_rounds
SET verify_sources = (
  SELECT json_group_array(u) FROM (
    SELECT value AS u FROM json_each(coalesce(nullif(funding_rounds.verify_sources, ''), '[]'))
    UNION
    SELECT x.u FROM (
      SELECT source_url AS u FROM funding_rounds WHERE id = 728
      UNION ALL
      SELECT value FROM json_each(coalesce(nullif((SELECT verify_sources FROM funding_rounds WHERE id = 728), ''), '[]'))
    ) x WHERE x.u IS NOT NULL AND x.u <> coalesce(funding_rounds.source_url, '')))
WHERE id = 964
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 728 AND gc.slug = 'onfire' AND g.round_type = 'Seed' AND g.amount_usd = 20000000)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 964 AND gc.slug = 'onfire' AND g.round_type = 'Series A' AND g.amount_usd = 14000000);

UPDATE funding_rounds
SET reported_total_usd = coalesce(reported_total_usd, 20000000),
    notes = CASE WHEN notes IS NULL OR notes = '' THEN '' ELSE notes || ' · ' END ||
      'Source total: $20M in funding, including this $14M Series A (TechCrunch, 27 Oct 2025); the other $6M is not tied to a round in the source. Earlier also stored as a $20M Seed (round #728).'
WHERE id = 964 AND instr(coalesce(notes, ''), 'Earlier also stored as a $20M Seed') = 0
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 728 AND gc.slug = 'onfire' AND g.round_type = 'Seed' AND g.amount_usd = 20000000)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 964 AND gc.slug = 'onfire' AND g.round_type = 'Series A' AND g.amount_usd = 14000000);

DELETE FROM round_investors WHERE round_id = 728
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 728 AND gc.slug = 'onfire' AND g.round_type = 'Seed' AND g.amount_usd = 20000000)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 964 AND gc.slug = 'onfire' AND g.round_type = 'Series A' AND g.amount_usd = 14000000);
DELETE FROM funding_rounds WHERE id = 728
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 728 AND gc.slug = 'onfire' AND g.round_type = 'Seed' AND g.amount_usd = 20000000)
  AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id WHERE g.id = 964 AND gc.slug = 'onfire' AND g.round_type = 'Series A' AND g.amount_usd = 14000000);

UPDATE companies
SET total_funding_usd = max(
      (SELECT coalesce(sum(amount_usd), 0) FROM funding_rounds WHERE company_id = companies.id),
      coalesce((SELECT reported_total_usd FROM funding_rounds WHERE company_id = companies.id AND reported_total_usd IS NOT NULL
                ORDER BY announced_date DESC, id ASC LIMIT 1), 0)),
    last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = companies.id ORDER BY announced_date DESC, id ASC LIMIT 1),
    last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = companies.id ORDER BY announced_date DESC, id ASC LIMIT 1)
WHERE slug = 'onfire';
