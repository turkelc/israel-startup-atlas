-- Duplicate cleanup, 15 Dec 2026 (branch dedupe-rounds-jobs). Decisions: Cem, 15 Dec 2026.
-- Safe to run twice: every step is guarded and the second run changes nothing.
-- Not in this file: OnFire (#728 / #964), see onfire.sql; Sett (#567 / #568) stays two rounds.

-- A. Apptor: #966 "Seed $5.5M" is the seed part of #453 "Pre-Seed + Seed $7M" (same day).
--    #966's source and investors move to #453, its figures go to #453's notes, then #966 is deleted.
--    Guard in every statement: only while #966 is still Apptor's Seed $5.5M (8 Dec 2026) and #453 is Apptor's
--    Pre-Seed + Seed. After the delete the guard is false, so a second run changes nothing.
-- A1. Investors of #966 that #453 does not have yet
INSERT INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
SELECT 453, ri.investor_id, ri.is_lead, ri.source_count, ri.source_urls
FROM round_investors ri
WHERE ri.round_id = 966 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'))
  AND ri.investor_id NOT IN (SELECT investor_id FROM round_investors WHERE round_id = 453);
-- A lead in #966 is a lead in #453
UPDATE round_investors SET is_lead = 1
WHERE round_id = 453 AND is_lead = 0 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'))
  AND investor_id IN (SELECT investor_id FROM round_investors WHERE round_id = 966 AND is_lead = 1);

-- A2. #966's article becomes a source of #453
UPDATE funding_rounds
SET verify_sources = json_insert(coalesce(nullif(verify_sources, ''), '[]'), '$[#]', (SELECT source_url FROM funding_rounds WHERE id = 966))
WHERE id = 453 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'))
  AND (SELECT source_url FROM funding_rounds WHERE id = 966) IS NOT NULL
  AND (SELECT source_url FROM funding_rounds WHERE id = 966) <> coalesce(source_url, '')
  AND NOT EXISTS (SELECT 1 FROM json_each(coalesce(nullif(verify_sources, ''), '[]')) WHERE value = (SELECT source_url FROM funding_rounds WHERE id = 966));

-- A3. #966's figures in #453's notes
UPDATE funding_rounds
SET notes = CASE WHEN notes IS NULL OR notes = '' THEN 'Also reported as Seed $5.5M (' || (SELECT source_url FROM funding_rounds WHERE id = 966) || ')'
                 ELSE notes || ' · Also reported as Seed $5.5M (' || (SELECT source_url FROM funding_rounds WHERE id = 966) || ')' END
WHERE id = 453 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'))
  AND instr(coalesce(notes, ''), 'Also reported as Seed $5.5M') = 0;

-- A4. Delete #966 (its investor links first; the table also cascades)
DELETE FROM round_investors WHERE round_id = 966 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'));
DELETE FROM funding_rounds WHERE id = 966 AND (EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 966 AND gc.slug = 'apptor' AND g.round_type = 'Seed' AND g.amount_usd = 5500000 AND g.announced_date = '2026-12-08')
     AND EXISTS (SELECT 1 FROM funding_rounds g JOIN companies gc ON gc.id = g.company_id
          WHERE g.id = 453 AND gc.slug = 'apptor' AND g.round_type = 'Pre-Seed + Seed'));

-- A5. Apptor's derived fields, as recomputeCompany sets them (total = larger of the rounds' sum and the latest
--     reported total; last round = latest date, lowest id on a tie). Runs every time; same result each time.
UPDATE companies
SET total_funding_usd = max(
      (SELECT coalesce(sum(amount_usd), 0) FROM funding_rounds WHERE company_id = companies.id),
      coalesce((SELECT reported_total_usd FROM funding_rounds WHERE company_id = companies.id AND reported_total_usd IS NOT NULL
                ORDER BY announced_date DESC, id ASC LIMIT 1), 0)),
    last_round_type = (SELECT round_type FROM funding_rounds WHERE company_id = companies.id ORDER BY announced_date DESC, id ASC LIMIT 1),
    last_round_date = (SELECT announced_date FROM funding_rounds WHERE company_id = companies.id ORDER BY announced_date DESC, id ASC LIMIT 1)
WHERE slug = 'apptor';

-- B. Job titles: outer spaces removed (titles keep their wording; job keys are not affected)
UPDATE job_postings SET title = trim(title) WHERE title <> trim(title);

-- C. Career-page postings listed twice on one page (same company, title, place and link): the later rows go.
--    ATS postings are never touched: one title in several places, or several openings, are real postings.
DELETE FROM job_postings
WHERE ats_provider = 'web' AND EXISTS (
  SELECT 1 FROM job_postings k
  WHERE k.company_id = job_postings.company_id AND k.ats_provider = 'web' AND k.id < job_postings.id
    AND lower(trim(k.title)) = lower(trim(job_postings.title)) AND lower(trim(k.location)) = lower(trim(job_postings.location))
    AND lower(rtrim(k.apply_url, '/')) = lower(rtrim(job_postings.apply_url, '/')));
