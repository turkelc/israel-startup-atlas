-- The rule (news_signals), the same in preview, apply and verify. Only headlines the extraction has closed and that are
-- neither a deal nor a company event (signal_type not Funding, Acquisition, IPO, Company event):
--   A: no company link and no tech verdict (is_tech not 1). The merged code leaves these out of the news list by itself
--      (a headline with no company or deal link needs is_tech = 1); apply.sql writes nothing on them.
--   B: linked to a company whose name is not in the headline or summary as a whole word (the old substring match:
--      "Al-Monitor" linked to Onit, "support" to Port). The merged code would still show these: apply.sql hides them.
-- Hides the rule B headlines: sets hidden_reason, with the company's name. Deletes nothing; no other column changes.
-- Safe to run twice (a hidden headline is no longer a candidate). Run schema.sql first.

UPDATE news_signals
SET hidden_reason = 'Hidden 2026-12-19: company link was part of another word ("' || (SELECT c.name FROM companies c WHERE c.id = news_signals.matched_company_id) || '")'
WHERE id IN (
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
SELECT id FROM f WHERE rule = 'B'
);
