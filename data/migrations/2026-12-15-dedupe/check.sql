-- READ-ONLY: after cleanup.sql. Expected values are in README.md.
SELECT 'apptor_rounds' AS q, count(*) AS n FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = 'apptor';
SELECT 'round_966_left' AS q, count(*) AS n FROM funding_rounds WHERE id = 966;
SELECT 'investors_of_966_left' AS q, count(*) AS n FROM round_investors WHERE round_id = 966;
SELECT 'apptor_453' AS q, r.round_type, r.amount_usd, r.verify_sources, r.notes,
       (SELECT count(*) FROM round_investors WHERE round_id = 453) AS investors
FROM funding_rounds r WHERE r.id = 453;
SELECT 'apptor_company' AS q, total_funding_usd, last_round_type, last_round_date FROM companies WHERE slug = 'apptor';
SELECT 'titles_with_outer_spaces' AS q, count(*) AS n FROM job_postings WHERE title <> trim(title);
SELECT 'web_postings_twice' AS q, count(*) AS n FROM job_postings j
WHERE j.ats_provider = 'web' AND EXISTS (SELECT 1 FROM job_postings k WHERE k.company_id = j.company_id AND k.ats_provider = 'web' AND k.id < j.id
  AND lower(trim(k.title)) = lower(trim(j.title)) AND lower(trim(k.location)) = lower(trim(j.location)) AND lower(rtrim(k.apply_url, '/')) = lower(rtrim(j.apply_url, '/')));
SELECT 'onfire_and_sett_untouched' AS q, id, round_type, amount_usd FROM funding_rounds WHERE id IN (567, 568, 728, 964) ORDER BY id;
