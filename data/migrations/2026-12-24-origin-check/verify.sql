-- Read-only. Run after apply.sql.
-- 1. Expected: terra-security visible, Acquired, valuation 500000000 "Acquisition by Palo Alto Networks";
--    company-1797366121051 "duplicate of Irregular"; irregular total 280000000 (with round 1006), last round Series B;
--    cellebrite, enlight, tat-technologies, sela "not a startup event: ..."; cmg "not an Israeli company: ..."; ngrid pending.
SELECT id, slug, name, hidden_reason, status, total_funding_usd, last_round_type, latest_valuation_usd, valuation_source, substr(israel_evidence, 1, 120) AS israel_evidence
FROM companies WHERE slug IN ('terra-security', 'sela', 'ngrid', 'cmg', 'cellebrite', 'enlight', 'tat-technologies', 'company-1797366121051', 'irregular', 'vetric')
   OR id IN (956, 562) ORDER BY slug;
-- 2. Terra: one exit on the company (206, Palo Alto Networks, $500M, 207's URL in other_sources); 207 detached
SELECT id, target_company_id, acquirer_name, price_usd, source_url, other_sources, substr(summary, 1, 60) AS summary FROM acquisitions WHERE id IN (206, 207);
-- 3. Terra headlines: expected none left on 562
SELECT matched_company_id, COUNT(*) FROM news_signals WHERE (title LIKE '%Terra%' OR summary LIKE '%Terra%') AND matched_company_id IN (562, 1014) GROUP BY 1;
-- 4. Irregular's rounds (expected 997 Series B $200M with the Globes note, 1006 Seed + Series A $80M); 989 keeps only its $200M duplicate
SELECT company_id, id, round_type, announced_date, amount_usd, substr(notes, -100) AS notes_end FROM funding_rounds WHERE company_id IN (989, 990) ORDER BY company_id, announced_date;
-- 5. Vetric: headlines and exits by company (expected: none about Vetric left on 956)
SELECT matched_company_id, COUNT(*) FROM news_signals WHERE matched_company_id IN (956, 1002) GROUP BY 1;
SELECT id, target_company_id, acquirer_name, other_sources FROM acquisitions WHERE target_company_id IN (956, 1002) OR id = 193;
-- 6. The health mail's origin list: expected 1 left (nGrid)
SELECT COUNT(*) AS still_pending_origin FROM companies WHERE hidden_reason = 'pending review: Israeli origin not stated in the source';
