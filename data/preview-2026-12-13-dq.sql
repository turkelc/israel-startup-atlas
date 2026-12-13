-- Read-only previews of the five data-quality fix files. Changes nothing.
--   turso db shell israel-startup-atlas < data/preview-2026-12-13-dq.sql

-- ===== fix-2026-12-13-dq-1-investors.sql =====
-- Each merge: does the alias record exist, does the final investor exist, how many round links / listings move
WITH m(alias, final) AS (VALUES
  ('40 North', '40North'),
  ('83 North', '83North'),
  ('AMD', 'AMD Ventures'),
  ('AT&T', 'AT&T Ventures'),
  ('Alpha Drive', 'AlphaDrive Ventures'),
  ('Bright Pixel Capital S.C.R. S.A.', 'BrightPixel Capital'),
  ('Carrier', 'Carrier Ventures'),
  ('Citi', 'Citi Ventures'),
  ('Citi Ventures Inc.', 'Citi Ventures'),
  ('ClearSky Security', 'ClearSky'),
  ('Coinbase', 'Coinbase Ventures'),
  ('D1 Capital', 'D1 Capital Partners'),
  ('Fidelity Management & Research LLC', 'Fidelity Management & Research Co.'),
  ('Georgian Partners Growth LP', 'Georgian'),
  ('GlenRock Israel', 'GlenRock'),
  ('GreatPoint Ventures (GPV)', 'GreatPoint Ventures'),
  ('GroundUp Ventures', 'Ground Up Ventures'),
  ('HackVC', 'Hack VC'),
  ('Hitachi', 'Hitachi Ventures'),
  ('IT-Farm Corp', 'IT-Farm'),
  ('Intel Capital Corp.', 'Intel Capital'),
  ('Koch Disruptive Technologies (KDT)', 'Koch Disruptive Technologies'),
  ('LeumiTech 77', 'LeumiTech77'),
  ('Micron', 'Micron Ventures'),
  ('More VC', 'MoreVC'),
  ('NewSpring Growth', 'NewSpring'),
  ('NextGear Ventures', 'Next Gear Ventures'),
  ('Next 47', 'Next47'),
  ('Nvidia Corp.', 'Nvidia'),
  ('Okta', 'Okta Ventures'),
  ('Olive Tree Ventures', 'OliveTree'),
  ('PayPal', 'PayPal Ventures'),
  ('Phoenix Insurance Company', 'Phoenix Insurance'),
  ('Planven Investments SA', 'Planven'),
  ('Qualcomm', 'Qualcomm Ventures'),
  ('Qumra Capita', 'Qumra Capital'),
  ('River Park Ventures', 'RiverPark Ventures'),
  ('S Capital VC', 'S Capital'),
  ('SCB 10X', 'SCB10X'),
  ('Salesforce', 'Salesforce Ventures'),
  ('Samsung', 'Samsung Ventures'),
  ('Samsung Venture Investments', 'Samsung Ventures'),
  ('Seed IL Ventures', 'SeedIL'),
  ('Snowflake', 'Snowflake Ventures'),
  ('SquarePeg Capital', 'Square Peg'),
  ('T. Rowe Price Associates, Inc.', 'T. Rowe Price'),
  ('Ten Eleven Ventures (1011vc)', 'Ten Eleven Ventures'),
  ('U.S. Venture Partners (USVP)', 'U.S. Venture Partners'),
  ('US Venture Partners', 'U.S. Venture Partners'),
  ('Venrock Associates L.P', 'Venrock')
)
SELECT m.alias, m.final, (SELECT COUNT(*) FROM investors WHERE name = m.alias) AS alias_exists, (SELECT COUNT(*) FROM investors WHERE name = m.final) AS final_exists,
  (SELECT COUNT(*) FROM round_investors WHERE investor_id = (SELECT id FROM investors WHERE name = m.alias ORDER BY id LIMIT 1)) AS links,
  (SELECT COUNT(*) FROM investor_portfolio WHERE investor_id = (SELECT id FROM investors WHERE name = m.alias ORDER BY id LIMIT 1)) AS listings
FROM m WHERE alias_exists > 0;
SELECT type, COUNT(*) FROM investors GROUP BY type ORDER BY type;
SELECT COUNT(*) AS investors, (SELECT COUNT(*) FROM round_investors) AS round_links FROM investors;

-- ===== fix-2026-12-13-dq-2-rounds.sql =====
WITH m(label, becomes) AS (VALUES ('Extension', 'Undisclosed'), ('Venture', 'Undisclosed'), ('Seed and Series A', 'Seed + Series A'), ('Series B2', 'Series B'), ('Early stage vc', 'Undisclosed'), ('Expanded round', 'Undisclosed'), ('Series A-1', 'Series A'), ('Two rounds', 'Undisclosed'), ('Equity + credit', 'Undisclosed'), ('Series C (Expanded)', 'Series C extension'), ('Seed & Series A', 'Seed + Series A'), ('Seed / Series A', 'Seed + Series A'))
SELECT c.name, r.round_type, m.becomes, r.announced_date FROM funding_rounds r JOIN m ON m.label = r.round_type JOIN companies c ON c.id = r.company_id ORDER BY c.name;
-- Companies whose last_round_type differs from their latest round
SELECT COUNT(*) FROM (SELECT c.name, c.last_round_type, (SELECT r.round_type FROM funding_rounds r WHERE r.company_id = c.id ORDER BY r.announced_date DESC, r.id LIMIT 1) AS latest FROM companies c WHERE EXISTS (SELECT 1 FROM funding_rounds r WHERE r.company_id = c.id) AND c.last_round_type IS NOT (SELECT r.round_type FROM funding_rounds r WHERE r.company_id = c.id ORDER BY r.announced_date DESC, r.id LIMIT 1));
-- Every stage label in use (anything odd not listed above stays as it is: review)
SELECT round_type, COUNT(*) FROM funding_rounds GROUP BY round_type ORDER BY 2 DESC;

-- ===== fix-2026-12-13-dq-3-jobs.sql =====
SELECT ats_provider, location, is_israel, COUNT(*) FROM job_postings WHERE location IN ('Tel Aviv, Israel', 'Israel / Remote', 'Israel / Global') GROUP BY 1, 2, 3;
SELECT location, is_israel, COUNT(*) FROM job_postings WHERE location IN ('Chicago, IL', 'Chicago, IL | Denver, CO | Phoenix, AZ | Remote, US', 'Chicago, IL | Detroit, MI | Remote (Midwest)', 'Kfar Yona', 'WI, IL') GROUP BY 1, 2;
-- Other locations counted as Israel that mention IL without "Israel" (not changed here: review)
SELECT location, COUNT(*) FROM job_postings WHERE is_israel = 1 AND (location LIKE '%, IL' OR location LIKE '%, IL %' OR location LIKE '%, IL,%' OR location LIKE '%, IL |%') AND location NOT LIKE '%Israel%' GROUP BY 1;
-- The Israeli-jobs KPI (Overview and Jobs) before
SELECT COUNT(*) AS israeli_jobs_visible FROM job_postings j JOIN companies c ON c.id = j.company_id WHERE c.hidden_reason IS NULL AND j.is_israel = 1;

-- ===== fix-2026-12-13-dq-4-websites.sql =====
WITH w(name, domain) AS (VALUES ('Alien', '20thcenturystudios.com'), ('Amatis Controls', 'greensoil-investments.com'), ('Amimon', 'rocotosolutions.com'), ('Approve', 'tipalti.com'), ('Avalor', 'zscaler.com'), ('BreezoMeter', 'mapsplatform.google.com'), ('Carbyne', 'calcalistech.com'), ('Covver', 'snappy.com'), ('Divvy', 'bill.com'), ('Flow Security', 'crowdstrike.com'), ('Gloat', 'synq.ai'), ('Granulate', 'intel.com'), ('Laminar Security', 'rubrik.com'), ('Link', 'coro.net'), ('Noname', 'akamai.com'), ('Savvy', 'sailpoint.com'), ('Solvo', 'cyesec.com'), ('Trail', 'cyera.com'), ('Unleash', 'zendesk.com'))
SELECT c.name, c.website, c.website_status, c.logo_url IS NOT NULL AS has_logo, c.israel_evidence, (SELECT COUNT(*) FROM job_postings j WHERE j.company_id = c.id) AS jobs, (SELECT SUM(is_israel) FROM job_postings j WHERE j.company_id = c.id) AS israeli_jobs FROM companies c JOIN w ON w.name = c.name AND w.domain = c.domain WHERE c.hidden_reason IS NULL;
SELECT id, name, website, hidden_reason, (SELECT COUNT(*) FROM funding_rounds r WHERE r.company_id = companies.id) AS rounds, (SELECT COUNT(*) FROM investor_portfolio p WHERE p.company_id = companies.id) AS listings FROM companies WHERE name IN ('Elio', 'Elio Labs');

-- ===== fix-2026-12-13-dq-5-sectors.sql =====
SELECT sector, COUNT(*) FROM companies WHERE hidden_reason IS NULL GROUP BY sector ORDER BY 2 DESC;
SELECT COUNT(*) AS without_tagline FROM companies WHERE hidden_reason IS NULL AND (tagline IS NULL OR tagline = '');

