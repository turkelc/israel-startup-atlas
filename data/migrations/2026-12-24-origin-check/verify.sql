-- Read-only. Run after apply.sql.
-- Expected: terra-security visible with the CTech quote; company-1797366121051 "duplicate of Irregular"; cellebrite,
-- enlight, tat-technologies, sela "not a startup event: ..." (if preview showed no rounds and an exit); cmg "not an
-- Israeli company: ..."; ngrid still pending; irregular visible.
SELECT slug, name, hidden_reason, substr(israel_evidence, 1, 140) AS israel_evidence FROM companies
WHERE slug IN ('terra-security', 'sela', 'ngrid', 'cmg', 'cellebrite', 'enlight', 'tat-technologies', 'company-1797366121051', 'irregular')
ORDER BY slug;
-- Irregular's round 997 notes end with the Globes article
SELECT id, round_type, amount_usd, substr(notes, -140) AS notes_end FROM funding_rounds WHERE id = 997;
-- Nothing left on the Hebrew duplicate except its own round(s)
SELECT 'job_postings' AS t, COUNT(*) FROM job_postings WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051')
UNION ALL SELECT 'news_signals', COUNT(*) FROM news_signals WHERE matched_company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051')
UNION ALL SELECT 'funding_rounds (stay, hidden)', COUNT(*) FROM funding_rounds WHERE company_id = (SELECT id FROM companies WHERE slug = 'company-1797366121051');
-- The health mail's origin list: expected 1 left (nGrid)
SELECT COUNT(*) AS still_pending_origin FROM companies WHERE hidden_reason = 'pending review: Israeli origin not stated in the source';
