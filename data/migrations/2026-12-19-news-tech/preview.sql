-- The rule (news_signals), the same in preview, apply and verify. Only headlines the extraction has closed and that are
-- neither a deal nor a company event (signal_type not Funding, Acquisition, IPO, Company event):
--   A: no company link and no tech verdict (is_tech not 1). The merged code leaves these out of the news list by itself
--      (a headline with no company or deal link needs is_tech = 1); apply.sql writes nothing on them.
--   B: linked to a company whose name is not in the headline or summary as a whole word (the old substring match:
--      "Al-Monitor" linked to Onit, "support" to Port). The merged code would still show these: apply.sql hides them.
-- READ-ONLY.

-- 1. Rule A: leave the news list when the code is merged (no write)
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
SELECT rule, id, substr(published_at, 1, 10) AS published, source, signal_type, title FROM f WHERE rule = 'A'
ORDER BY published_at DESC, id DESC;

-- 2. Rule B: hidden by apply.sql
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
SELECT rule, id, substr(published_at, 1, 10) AS published, source, signal_type, company AS linked_company, title FROM f WHERE rule = 'B'
ORDER BY published_at DESC, id DESC;

-- 3. Counts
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
SELECT count(*) AS all_headlines, sum(rule = 'A') AS leave_list_rule_a, sum(rule = 'B') AS hide_rule_b,
  sum(rule IS NULL) AS unchanged FROM f;
