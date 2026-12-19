-- Backfill of 2026 rounds (19 Dec 2026): stages written in the round's articles, and investors named in the round's
-- own article, for rounds with none. Production ids, from the live site's public API on 19 Dec 2026. Every change
-- carries its source URL. Generated; see README.md.
-- READ-ONLY. After apply.sql.

-- 1. Stages set (expect 6 rows, new type, note with the source)
SELECT r.id, c.slug, r.round_type, c.last_round_type, c.valuation_source, substr(r.notes, -160) AS note_end FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE r.id IN (1005, 997, 449, 447, 425, 353) ORDER BY r.id DESC;

-- 2. Investors per round (expect 33 rows; added/leads as in the README table)
SELECT r.id, c.slug, count(ri.id) AS investors, sum(ri.is_lead) AS leads FROM funding_rounds r JOIN companies c ON c.id = r.company_id LEFT JOIN round_investors ri ON ri.round_id = r.id WHERE r.id IN (975, 440, 434, 422, 420, 411, 402, 401, 394, 388, 389, 379, 377, 354, 346, 343, 338, 326, 315, 313, 306, 292, 284, 279, 276, 271, 709, 258, 257, 252, 248, 230, 226) GROUP BY r.id ORDER BY r.id DESC;

-- 3. Totals (expect links = 141, new_investors = 50)
SELECT (SELECT count(*) FROM round_investors WHERE round_id IN (975, 440, 434, 422, 420, 411, 402, 401, 394, 388, 389, 379, 377, 354, 346, 343, 338, 326, 315, 313, 306, 292, 284, 279, 276, 271, 709, 258, 257, 252, 248, 230, 226)) AS links, (SELECT count(*) FROM investors WHERE slug IN ('f-capital', 'ida-venture-partners', 'q-fund', 'castle-island-ventures', 'new-york-life-ventures', 'sbi-us-gateway-fund', 'u-i', 'velocity', 'olivtree', 'seth-merrin', 'david-phelps', 'elah-fund', 'rothschild-fund', 'sadot-innovation', 'tene-fund', 'biobee', 'gidulei-sade-dganim', 'mishkey-hevel-aza-group', 'israel-innovation-authority', 'ami-luttwak', 'dig-ventures', 'mohari-ventures', 'human-capital', 'avigdor-willenz', 'seedcamp', 'factorial-capital', 'madrona', 'pitango-healthtech', 'bertelsmann-healthcare-investments', 'gc-ventures', 'newhealth-ventures', 'shoni-top-ventures', 'esplanade-ventures', 'svci', 'jefferies-family-office', 'venture-israel', 'clutch-capital', 'bright-data', 'afg-partners', 'selva-ventures', 'amplify-partners', 'thomas-seifert', 'dnipro-vc', 'table-management', 'ilex-medical', 'louisiana-growth-fund', 'cancer-focus-fund', 'dan-adika', 'andrew-parker', 's-capital-vc')) AS new_investors;
