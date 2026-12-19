-- The rule (news_signals), the same in preview, apply and verify. Only headlines the extraction has closed and that are
-- neither a deal nor a company event (signal_type not Funding, Acquisition, IPO, Company event):
--   A: no company link and no tech verdict (is_tech not 1). The merged code leaves these out of the news list by itself
--      (a headline with no company or deal link needs is_tech = 1); apply.sql writes nothing on them.
--   B: linked to a company whose name is not in the headline or summary as a whole word (the old substring match:
--      "Al-Monitor" linked to Onit, "support" to Port). The merged code would still show these: apply.sql hides them.
-- READ-ONLY. After apply.sql.

-- 1. Hidden by apply.sql (expect the preview's rule B count)
SELECT count(*) AS hidden_rule_b FROM news_signals WHERE hidden_reason LIKE 'Hidden 2026-12-19: company link was part of another word%';

-- 2. Nothing left for rule B (expect 0), and no deal or company event hidden (expect 0)
WITH t AS (
  SELECT n.id, n.published_at, n.source, n.signal_type, n.title, n.matched_company_id, c.name AS company,
    n.extracted_at IS NOT NULL AND n.hidden_reason IS NULL AND n.signal_type NOT IN ('Funding', 'Acquisition', 'IPO', 'Company event') AND coalesce(n.is_tech, 0) <> 1 AS candidate,
    ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(n.title || ' ' || coalesce(n.summary, '')), ',', ' '), '.', ' '), ':', ' '), ';', ' '), '!', ' '), '?', ' '), '''', ' '), '"', ' '), '(', ' '), ')', ' '), '-', ' '), '–', ' '), '—', ' '), '’', ' '), '“', ' '), '”', ' '), '/', ' '), '|', ' '), '&', ' ') || ' ' AS words,
    ' ' || trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(c.name), ',', ' '), '.', ' '), ':', ' '), ';', ' '), '!', ' '), '?', ' '), '''', ' '), '"', ' '), '(', ' '), ')', ' '), '-', ' '), '–', ' '), '—', ' '), '’', ' '), '“', ' '), '”', ' '), '/', ' '), '|', ' '), '&', ' ')) || ' ' AS name_words
  FROM news_signals n LEFT JOIN companies c ON c.id = n.matched_company_id
),
f AS (
  SELECT *, CASE
    WHEN candidate AND matched_company_id IS NULL THEN 'A'
    WHEN candidate AND matched_company_id IS NOT NULL AND words NOT LIKE '%' || name_words || '%' THEN 'B'
  END AS rule FROM t
)
SELECT sum(rule = 'B') AS left_rule_b,
  (SELECT count(*) FROM news_signals WHERE hidden_reason LIKE 'Hidden 2026-12-19:%' AND signal_type IN ('Funding', 'Acquisition', 'IPO', 'Company event')) AS deals_hidden
FROM f;

-- 3. The overview's news list as the merged code shows it: the newest 12 visible headlines
SELECT n.id, substr(n.published_at, 1, 10) AS published, n.source, n.signal_type, c.name AS company, n.title
FROM news_signals n LEFT JOIN companies c ON c.id = n.matched_company_id
WHERE n.hidden_reason IS NULL
  AND ((n.extracted_at IS NOT NULL AND n.signal_type IN ('Funding', 'Acquisition', 'IPO', 'Company event')) OR n.matched_company_id IS NOT NULL OR n.is_tech = 1)
ORDER BY n.published_at DESC LIMIT 12;
