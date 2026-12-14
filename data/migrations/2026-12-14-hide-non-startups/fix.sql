-- Hide non-startups, record sourced IPOs and acquisitions (branch data-fix-non-startups, 14 Dec 2026).
-- Data only: no schema change, no DELETE. Every statement is guarded by id AND name, so it does nothing if an id
-- points at a different company, and is safe to run twice. See README.md in this folder.
--
-- Read-only preview (everything above BEGIN):
--   sed '/^BEGIN;/,$d' data/migrations/2026-12-14-hide-non-startups/fix.sql | turso db shell israel-startup-atlas
-- Apply (after a backup):
--   turso db shell israel-startup-atlas < data/migrations/2026-12-14-hide-non-startups/fix.sql

-- PREVIEW 1: companies this file hides (expect 30 rows, all with hidden_reason empty)
SELECT id, name, origin, status, hidden_reason FROM companies WHERE id IN (966,967,968,970,972,984,985,969,956,957,958,959,960,975,976,978,979,980,983,931,932,933,937,938,939,940,917,771,877,952) ORDER BY id;

-- PREVIEW 2: companies that get a sourced exit (expect 22 rows, all status Active)
SELECT id, name, status, is_unicorn, hidden_reason FROM companies WHERE id IN (605,17,24,25,606,673,681,768,868,886,906,962,963,778,699,903,1,539,721,508,676,954) ORDER BY id;

-- PREVIEW 3: exit rows these companies already have (expect 0 rows; an existing row means that INSERT is skipped)
SELECT id, target_company_id, target_name, exit_type, acquirer_name, announced_date FROM acquisitions WHERE target_company_id IN (605,17,24,25,606,673,681,768,868,886,906,962,963,778,699,903,1,539,721,508,676,954);

-- PREVIEW 5: Flex as it is now (expect domain flex.com) and no other company on getflex.com (expect 1 row only)
SELECT id, name, website, domain, hq_city, substr(tagline, 1, 60) AS tagline, logo_url, israel_evidence, ats_provider, ats_board_token FROM companies WHERE id = 877 OR domain = 'getflex.com';

-- PREVIEW 6: funds whose Israel-only flag is cleared (expect 3 rows, israel_only 1)
SELECT id, slug, name, israel_only FROM investors WHERE slug IN ('collider-ventures','hanaco-ventures','greensoil-investments');

-- PREVIEW 4: acquisition records of hidden companies that stay (Arkia, Netafim, placeholders): nothing here changes
SELECT id, target_company_id, target_name, acquirer_name, announced_date FROM acquisitions WHERE target_company_id IN (966,967,968,970,972,984,985,969,956,957,958,959,960,975,976,978,979,980,983,931,932,933,937,938,939,940,917,771,877,952) ORDER BY target_company_id;

BEGIN;

-- 1. Hide (never delete). Only rows that are not hidden yet.
-- Nebius: board discovery; Amsterdam-based
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 966 AND name = 'Nebius' AND hidden_reason IS NULL;
-- MongoDB: board discovery; US company
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 967 AND name = 'MongoDB' AND hidden_reason IS NULL;
-- Veracyte: board discovery; US company
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 968 AND name = 'Veracyte' AND hidden_reason IS NULL;
-- Figma: board discovery; US company
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 970 AND name = 'Figma' AND hidden_reason IS NULL;
-- Astera Labs: board discovery; US company
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 972 AND name = 'Astera Labs' AND hidden_reason IS NULL;
-- Wolt: board discovery; Finnish company (DoorDash)
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 984 AND name = 'Wolt' AND hidden_reason IS NULL;
-- WorldQuant: board discovery; US company
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 985 AND name = 'WorldQuant' AND hidden_reason IS NULL;
-- Interview Engineering: board discovery
UPDATE companies SET hidden_reason = 'pending review: origin unknown', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 969 AND name = 'Interview Engineering' AND hidden_reason IS NULL;
-- Israeli startup: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 956 AND name = 'Israeli startup' AND hidden_reason IS NULL;
-- Stealth Startup: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 957 AND name = 'Stealth Startup' AND hidden_reason IS NULL;
-- Ofer Ben-Noon startup: news placeholder; on the manual review list
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 958 AND name = 'Ofer Ben-Noon startup' AND hidden_reason IS NULL;
-- 3 Israeli startups: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 959 AND name = '3 Israeli startups' AND hidden_reason IS NULL;
-- Unnamed Israeli blockchain startup: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 960 AND name = 'Unnamed Israeli blockchain startup' AND hidden_reason IS NULL;
-- Unnamed drone-detection startup: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 975 AND name = 'Unnamed drone-detection startup' AND hidden_reason IS NULL;
-- Unnamed Startup: news placeholder
UPDATE companies SET hidden_reason = 'not a company: unnamed in the source', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 976 AND name = 'Unnamed Startup' AND hidden_reason IS NULL;
-- Netafim: acquisition record kept
UPDATE companies SET hidden_reason = 'not a startup', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 978 AND name = 'Netafim' AND hidden_reason IS NULL;
-- Arkia: acquisition record kept
UPDATE companies SET hidden_reason = 'not a startup', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 979 AND name = 'Arkia' AND hidden_reason IS NULL;
-- Oolka: Bengaluru, India - https://yourstory.com/2026/12/oolka-raises-45-million-series-b-led-by-bessemer-venture-partners
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 980 AND name = 'Oolka' AND hidden_reason IS NULL;
-- Terra Industries: Nigeria - https://itweb.africa/article/nigerian-terra-industries-secures-118m-for-expansion/RgeVDvPRg1DMKJN3
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 983 AND name = 'Terra Industries' AND hidden_reason IS NULL;
-- RedStone Finance: portfolio; Switzerland (Baar)
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 931 AND name = 'RedStone Finance' AND hidden_reason IS NULL;
-- Limitless Exchange: portfolio; Ukrainian-founded, New York
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 932 AND name = 'Limitless Exchange' AND hidden_reason IS NULL;
-- Forta: portfolio; Forta Foundation, Cayman Islands; built by OpenZeppelin
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 933 AND name = 'Forta' AND hidden_reason IS NULL;
-- Hummingbot: portfolio; CoinAlpha, Mountain View, California
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 937 AND name = 'Hummingbot' AND hidden_reason IS NULL;
-- StakeWise: portfolio; Tallinn, Estonia
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 938 AND name = 'StakeWise' AND hidden_reason IS NULL;
-- Start9: portfolio; Denver, Colorado
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 939 AND name = 'Start9' AND hidden_reason IS NULL;
-- Index Coop: portfolio; DAO founded by Set Labs (San Francisco)
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 940 AND name = 'Index Coop' AND hidden_reason IS NULL;
-- Procore: portfolio (GreenSoil); Procore Technologies, US, NYSE: PCOR
UPDATE companies SET hidden_reason = 'not an Israeli company', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 917 AND name = 'Procore' AND hidden_reason IS NULL;
-- Meitav: portfolio (BRM Group); Meitav investment house, TASE-listed
UPDATE companies SET hidden_reason = 'not a startup', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 771 AND name = 'Meitav' AND hidden_reason IS NULL;
-- Flex: portfolio (Hanaco); the right company is Flex, New York (getflex.com); data fixed in section 4
UPDATE companies SET hidden_reason = 'pending review: portfolio company without Israel evidence', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 877 AND name = 'Flex' AND hidden_reason IS NULL;
-- Edikted UK: UK storefront (edikted.co.uk) of Edikted (id 773, Israeli-founded)
UPDATE companies SET hidden_reason = 'duplicate of Edikted', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 952 AND name = 'Edikted UK' AND hidden_reason IS NULL;

-- 2. Sourced exits. Inserted only if the company has no exit row of that type yet.
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 605, 'JFrog', NULL, 'NASDAQ: FROG', '2020-09-16', '2020-09-16', NULL, 'Closed', 'JFrog IPO: priced 15 Sep 2020, trading on Nasdaq (FROG) from 16 Sep 2020.', 'https://investors.jfrog.com/news/news-details/2020/JFrog-Announces-Pricing-of-Its-Initial-Public-Offering/default.aspx', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 605 AND name = 'JFrog')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 605 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 17, 'monday.com', NULL, 'NASDAQ: MNDY', '2021-06-10', '2021-06-10', NULL, 'Closed', 'monday.com IPO: priced 9 Jun 2021, trading on Nasdaq (MNDY) from 10 Jun 2021.', 'https://ir.monday.com/news-and-events/news-releases/news-details/2021/monday.com-Announces-Pricing-of-its-Initial-Public-Offering/default.aspx', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 17 AND name = 'monday.com')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 17 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 24, 'Similarweb', NULL, 'NYSE: SMWB', '2021-05', NULL, NULL, 'Closed', 'Similarweb IPO on the NYSE (SMWB), priced May 2021.', 'https://ir.similarweb.com/news-events/press-releases/detail/25/similarweb-announces-pricing-of-initial-public-offering', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 24 AND name = 'Similarweb')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 24 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 25, 'Pagaya', NULL, 'NASDAQ: PGY', '2022-06-23', '2022-06-22', NULL, 'Closed', 'Pagaya listed via SPAC merger (EJF Acquisition Corp.): closed 22 Jun 2022, trading on Nasdaq (PGY) from 23 Jun 2022.', 'https://investor.pagaya.com/news-releases/news-release-details/pagaya-announces-closing-business-combination', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 25 AND name = 'Pagaya')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 25 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 606, 'Taboola', NULL, 'NASDAQ: TBLA', '2021-06', NULL, NULL, 'Closed', 'Taboola listed via SPAC merger (ION Acquisition Corp 1), approved 28 Jun 2021; trading on Nasdaq (TBLA) expected from 30 Jun 2021. Exact first trading day not confirmed in this source.', 'https://www.businesswire.com/news/home/20210628005767/en/', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 606 AND name = 'Taboola')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 606 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 673, 'Valens', NULL, 'NYSE: VLN', '2021-09-30', '2021-09-29', NULL, 'Closed', 'Valens Semiconductor listed via SPAC merger (PTK Acquisition Corp.): closed 29 Sep 2021, trading on the NYSE (VLN) from 30 Sep 2021.', 'https://prnewswire.com/il/news-releases/valens-semiconductor-and-ptk-acquisition-corp-announce-closing-of-business-combination-301387788.html', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 673 AND name = 'Valens')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 673 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 681, 'Innoviz', NULL, 'NASDAQ: INVZ', '2021-04-05', '2021-04-05', NULL, 'Closed', 'Innoviz Technologies listed on Nasdaq (INVZ) via SPAC merger (Collective Growth Corp.), closed 5 Apr 2021.', 'https://prnewswire.com/il/news-releases/innoviz-technologies-and-collective-growth-corporation-announce-closing-of-business-combination-820189226.html', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 681 AND name = 'Innoviz')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 681 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 768, 'eToro', NULL, 'NASDAQ: ETOR', '2025-05-14', '2025-05-14', NULL, 'Closed', 'eToro IPO: priced 13 May 2025, trading on Nasdaq (ETOR) from 14 May 2025.', 'https://www.nasdaq.com/press-release/etoro-announces-pricing-upsized-initial-public-offering-2025-05-13', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 768 AND name = 'eToro')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 768 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 868, 'Via', NULL, 'NYSE: VIA', '2025-09-11', NULL, NULL, 'Closed', 'Via Transportation IPO on the NYSE (VIA), priced 11 Sep 2025.', 'https://www.businesswire.com/news/home/20250911720551/en/Via-Announces-Pricing-of-Initial-Public-Offering', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 868 AND name = 'Via')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 868 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 886, 'Arbe', NULL, 'NASDAQ: ARBE', '2021-10-08', '2021-10-07', NULL, 'Closed', 'Arbe Robotics listed via SPAC merger (Industrial Tech Acquisitions): closed 7 Oct 2021, trading on Nasdaq (ARBE) from 8 Oct 2021 (SEC 8-K).', 'https://www.sec.gov/Archives/edgar/data/1816696/000121390021052666/ea148791-8k_industrail.htm', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 886 AND name = 'Arbe')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 886 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 906, 'Outbrain', NULL, 'NASDAQ: OB', '2021-07-23', '2021-07-23', NULL, 'Closed', 'Outbrain IPO: priced 22 Jul 2021, trading on Nasdaq (OB) from 23 Jul 2021. Renamed Teads Holding Co. in June 2025, now Nasdaq: TEAD (SEC 10-K: https://www.sec.gov/Archives/edgar/data/1454938/000145493826000015/tead-20251231.htm).', 'https://www.globenewswire.com/news-release/2021/07/23/2267809/0/en/outbrain-inc-announces-pricing-of-initial-public-offering.html', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 906 AND name = 'Outbrain')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 906 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 962, 'Rail Vision', NULL, 'NASDAQ: RVSN', '2022-03-31', '2022-04-04', NULL, 'Closed', 'Rail Vision IPO: trading on Nasdaq (RVSN) from 31 Mar 2022, offering closed 4 Apr 2022 (https://www.globenewswire.com/news-release/2022/04/04/2415874/0/en/Rail-Vision-Ltd-Announces-Closing-of-15-6-Million-Initial-Public-Offering.html).', 'https://www.nasdaq.com/market-activity/stocks/rvsn', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 962 AND name = 'Rail Vision')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 962 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 963, 'Ceva', NULL, 'NASDAQ: CEVA', '2002-11-01', '2002-11-01', NULL, 'Closed', 'Ceva began trading on Nasdaq on 1 Nov 2002 as ParthusCeva (SEC filing: https://www.sec.gov/Archives/edgar/data/0000915778/000089843002004114/dex992.htm); listed today as CEVA.', 'https://www.nasdaq.com/market-activity/stocks/ceva', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 963 AND name = 'Ceva')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 963 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 778, 'Playtika Ltd.', NULL, 'NASDAQ: PLTK', '2021-01-15', '2021-01-20', NULL, 'Closed', 'Playtika IPO: priced 14 Jan 2021, trading on Nasdaq (PLTK) from 15 Jan 2021, closed 20 Jan 2021.', 'https://investors.playtika.com/news-releases/news-release-details/playtika-announces-pricing-initial-public-offering/', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 778 AND name = 'Playtika Ltd.')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 778 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 699, 'RadCom', NULL, 'NASDAQ: RDCM', '1997-09', NULL, NULL, 'Closed', 'RADCOM IPO on Nasdaq (RDCM) in September 1997 (https://en.wikipedia.org/wiki/Radcom_Ltd.).', 'https://www.nasdaq.com/market-activity/stocks/rdcm', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 699 AND name = 'RadCom')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 699 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 903, 'NextFerm', NULL, 'TASE: NXFR', '2021-01', NULL, NULL, 'Closed', 'NextFerm Technologies completed its IPO on the Tel Aviv Stock Exchange in January 2021, raising NIS 30M. It later suspended operations (https://en.globes.co.il/en/article-food-tech-co-nextferm-suspends-operations-1001506800).', 'https://en.globes.co.il/en/article-1001358534', 'IPO'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 903 AND name = 'NextFerm')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 903 AND exit_type = 'IPO');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 1, 'Wiz', NULL, 'Google', '2025-03', '2026-03-11', NULL, 'Closed', 'Google agreed to acquire Wiz for $32B in March 2025 and completed the acquisition on 11 Mar 2026 (https://cloud.google.com/blog/products/identity-security/google-completes-acquisition-of-wiz).', 'https://www.nasdaq.com/press-release/google-completes-acquisition-wiz-2026-03-11', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 1 AND name = 'Wiz')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 1 AND exit_type = 'Acquisition');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 539, 'Granulate', NULL, 'Intel', '2022-03-31', NULL, NULL, 'Closed', 'Intel announced the acquisition of Granulate on 31 Mar 2022; Globes reports it was acquired in 2022 for $650M (https://en.globes.co.il/en/article-1001492599). Completion date not confirmed.', 'https://www.intc.com/news-events/press-releases/detail/1535/intel-to-acquire-granulate', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 539 AND name = 'Granulate')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 539 AND exit_type = 'Acquisition');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 721, 'Walkme', NULL, 'SAP', '2024-09-12', '2024-09-12', NULL, 'Closed', 'SAP completed its acquisition of WalkMe on 12 Sep 2024.', 'https://news.sap.com/2024/09/sap-completes-walkme-acquisition/', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 721 AND name = 'Walkme')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 721 AND exit_type = 'Acquisition');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 508, 'Next Insurance', NULL, 'ERGO (Munich Re)', '2025-07-01', '2025-07-01', NULL, 'Closed', 'ERGO (Munich Re) completed its $2.6B acquisition of Next Insurance on 1 Jul 2025.', 'https://www.ergo.com/en/newsroom/media-information/2025/20250701-ergo-acquisition-next-insurance', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 508 AND name = 'Next Insurance')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 508 AND exit_type = 'Acquisition');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 676, 'Flow Security', NULL, 'CrowdStrike', '2024-03-26', '2024-03-26', NULL, 'Closed', 'CrowdStrike acquired Flow Security on 26 Mar 2024 (CrowdStrike 10-Q).', 'https://www.sec.gov/Archives/edgar/data/1535527/000153552724000013/crwd-20240430.htm', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 676 AND name = 'Flow Security')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 676 AND exit_type = 'Acquisition');
INSERT INTO acquisitions (target_company_id, target_name, acquirer_company_id, acquirer_name, announced_date, closed_date, price_usd, deal_status, summary, source_url, exit_type)
  SELECT 954, 'Innovid', NULL, 'Mediaocean', '2025-02-13', '2025-02-13', NULL, 'Closed', 'Mediaocean completed its acquisition of Innovid on 13 Feb 2025.', 'https://www.businesswire.com/news/home/20250213904509/en/Mediaocean-Completes-Acquisition-of-Innovid-Creating-the-Premier-Global-Independent-Omnichannel-Ad-Tech-Platform', 'Acquisition'
  WHERE EXISTS (SELECT 1 FROM companies WHERE id = 954 AND name = 'Innovid')
    AND NOT EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 954 AND exit_type = 'Acquisition');

-- 3. Status, as recomputeCompany derives it from the latest exit: IPO -> Public, acquisition -> Acquired,
--    is_unicorn = 0 (a unicorn is private). price_usd is NULL, so valuation fields stay as they are.
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 605 AND name = 'JFrog' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 605 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 17 AND name = 'monday.com' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 17 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 24 AND name = 'Similarweb' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 24 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 25 AND name = 'Pagaya' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 25 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 606 AND name = 'Taboola' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 606 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 673 AND name = 'Valens' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 673 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 681 AND name = 'Innoviz' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 681 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 768 AND name = 'eToro' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 768 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 868 AND name = 'Via' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 868 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 886 AND name = 'Arbe' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 886 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 906 AND name = 'Outbrain' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 906 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 962 AND name = 'Rail Vision' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 962 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 963 AND name = 'Ceva' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 963 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 778 AND name = 'Playtika Ltd.' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 778 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 699 AND name = 'RadCom' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 699 AND exit_type = 'IPO');
UPDATE companies SET status = 'Public', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 903 AND name = 'NextFerm' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 903 AND exit_type = 'IPO');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 1 AND name = 'Wiz' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 1 AND exit_type = 'Acquisition');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 539 AND name = 'Granulate' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 539 AND exit_type = 'Acquisition');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 721 AND name = 'Walkme' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 721 AND exit_type = 'Acquisition');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 508 AND name = 'Next Insurance' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 508 AND exit_type = 'Acquisition');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 676 AND name = 'Flow Security' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 676 AND exit_type = 'Acquisition');
UPDATE companies SET status = 'Acquired', is_unicorn = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 954 AND name = 'Innovid' AND status = 'Active' AND EXISTS (SELECT 1 FROM acquisitions WHERE target_company_id = 954 AND exit_type = 'Acquisition');

-- 4. Flex (877): the website lookup matched Flex Ltd. (flex.com, Singapore manufacturer). Hanaco's portfolio page
--    names the company it backs: Flex, New York, rent splitting, getflex (https://hanacovc.com/companies/flex/).
--    Website corrected; everything taken from flex.com is cleared: tagline, HQ, logo, Israel evidence, careers board.
--    The 30 jobs already scraped from flex.com/careers stay in job_postings (never shown: the company is hidden).
UPDATE companies SET website = 'https://getflex.com', domain = 'getflex.com',
  tagline = 'Lets residential renters split monthly rent into multiple payments', tagline_source = 'https://hanacovc.com/companies/flex/',
  description = '', hq_city = '', logo_url = NULL, israel_evidence = NULL, website_status = NULL, website_checked_at = NULL,
  ats_provider = NULL, ats_board_token = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id = 877 AND name = 'Flex' AND domain = 'flex.com'
    AND NOT EXISTS (SELECT 1 FROM companies WHERE domain = 'getflex.com');

-- 5. Funds that invest outside Israel are not Israel-only: their portfolio no longer counts as Israel evidence.
--    (src/db/seed-funds.ts sets the same on the next portfolio crawl.)
UPDATE investors SET israel_only = 0 WHERE slug = 'collider-ventures' AND name = 'Collider Ventures' AND israel_only = 1;
UPDATE investors SET israel_only = 0 WHERE slug = 'hanaco-ventures' AND name = 'Hanaco Ventures' AND israel_only = 1;
UPDATE investors SET israel_only = 0 WHERE slug = 'greensoil-investments' AND name = 'GreenSoil Investments' AND israel_only = 1;

COMMIT;

-- CHECK 1: expect 30 rows, each with its new hidden_reason
SELECT id, name, hidden_reason FROM companies WHERE id IN (966,967,968,970,972,984,985,969,956,957,958,959,960,975,976,978,979,980,983,931,932,933,937,938,939,940,917,771,877,952) ORDER BY id;
-- CHECK 2: expect 22 rows: 16 Public, 6 Acquired, is_unicorn 0
SELECT id, name, status, is_unicorn FROM companies WHERE id IN (605,17,24,25,606,673,681,768,868,886,906,962,963,778,699,903,1,539,721,508,676,954) ORDER BY status, id;
-- CHECK 3: expect 0 (no visible company with an exit row is still Active)
SELECT COUNT(*) AS exit_but_active FROM companies c WHERE c.hidden_reason IS NULL AND c.status = 'Active'
  AND EXISTS (SELECT 1 FROM acquisitions a WHERE a.target_company_id = c.id);
-- CHECK 4: expect 0 (no exit without a source)
SELECT COUNT(*) AS exits_without_source FROM acquisitions WHERE source_url IS NULL OR source_url = '';
-- CHECK 5: Flex on getflex.com, cleared fields; funds israel_only 0
SELECT id, name, domain, hq_city, logo_url, israel_evidence, ats_provider, hidden_reason FROM companies WHERE id = 877;
SELECT slug, israel_only FROM investors WHERE slug IN ('collider-ventures','hanaco-ventures','greensoil-investments');
