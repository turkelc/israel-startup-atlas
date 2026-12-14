# Hide non-startups, record sourced IPOs and acquisitions (14 Dec 2026)

**Status: not applied yet.** Data only: **no schema change**, no DELETE. Branch `data-fix-non-startups`.
The code in the PR can be merged before or after this file runs; neither depends on the other.

`fix.sql` uses **production ids** (the local snapshot's ids differ after 955). Every statement is guarded by
`id AND name`, so it does nothing if an id points at a different company. It is safe to run twice: hides only
touch rows whose `hidden_reason` is empty, and exits are inserted only if the company has none of that type.

## What it changes
1. **Hides 19 companies** (`hidden_reason`; nothing is deleted, acquisition records stay):
   - `not an Israeli company`: 966 Nebius, 967 MongoDB, 968 Veracyte, 970 Figma, 972 Astera Labs, 984 Wolt,
     985 WorldQuant (all from board discovery).
   - `not an Israeli company`, **proposed**, check before running: 980 Oolka (Bengaluru, India) and 983 Terra
     Industries (Nigeria), both created from news. To keep them visible, delete their two `UPDATE` lines.
   - `pending review: origin unknown`: 969 Interview Engineering.
   - `not a company: unnamed in the source`: 956, 957, 958, 959, 960, 975, 976.
   - `not a startup`: 978 Netafim, 979 Arkia. Their acquisition records stay.
2. **Inserts 19 sourced exits** (`acquisitions`, each with a `source_url` and a summary that cites it):
   - IPOs: JFrog, monday.com, Similarweb, Pagaya, Taboola, Valens, Innoviz, eToro, Via, Arbe, Outbrain (now
     Teads, TEAD), Rail Vision and Ceva. Rail Vision and Ceva use their Nasdaq listing pages as the source.
   - Acquisitions: Wiz (Google, completed 11 Mar 2026), Granulate (Intel), WalkMe (SAP), Next Insurance (ERGO),
     Flow Security (CrowdStrike), Innovid (Mediaocean).
   - `price_usd` stays NULL, so valuation fields don't change. The amounts are in the summaries.
3. **Sets status** for those 19 companies exactly as `recomputeCompany` derives it: IPO → `Public`, acquisition
   → `Acquired`, `is_unicorn = 0`. They then stop getting Growth Signals tiers, which are given only to Active
   companies. Unicorn counts on the site drop for the ones that were marked unicorns.

## Apply
```sh
# 0. Backup (from the repo root)
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql; turso db shell israel-startup-atlas .dump > "$B"; ls -lh "$B"

# 1. Read-only preview: everything above BEGIN
sed '/^BEGIN;/,$d' data/migrations/2026-12-14-hide-non-startups/fix.sql | turso db shell israel-startup-atlas

# 2. Apply
turso db shell israel-startup-atlas < data/migrations/2026-12-14-hide-non-startups/fix.sql
```
**Expected preview:**
- PREVIEW 1: 19 rows, `hidden_reason` empty.
- PREVIEW 2: 19 rows, all `Active`.
- PREVIEW 3: 0 rows.
- PREVIEW 4: the existing acquisition rows of Arkia, Netafim and the placeholders.

**Expected checks at the end:**
- CHECK 1: 19 hidden.
- CHECK 2: 13 Public and 6 Acquired, `is_unicorn` 0.
- CHECK 3: 0.
- CHECK 4: 0.

If PREVIEW 2 shows a name that differs from the file, that company's statements do nothing. Tell Claude rather
than editing ids by hand.

Afterwards, refresh the Growth Signals sheet and recalculate before any release.

## Rollback
Note: a company whose exit INSERT was skipped (it already had one) keeps that older row.
```sql
UPDATE companies SET hidden_reason = NULL WHERE id IN (956,957,958,959,960,966,967,968,969,970,972,975,976,978,979,980,983,984,985);
-- exits added by this file, matched by company and exact source URL, then status back to Active:
DELETE FROM acquisitions WHERE
  (target_company_id = 605 AND source_url = 'https://investors.jfrog.com/news/news-details/2020/JFrog-Announces-Pricing-of-Its-Initial-Public-Offering/default.aspx')
  OR (target_company_id = 17 AND source_url = 'https://ir.monday.com/news-and-events/news-releases/news-details/2021/monday.com-Announces-Pricing-of-its-Initial-Public-Offering/default.aspx')
  OR (target_company_id = 24 AND source_url = 'https://ir.similarweb.com/news-events/press-releases/detail/25/similarweb-announces-pricing-of-initial-public-offering')
  OR (target_company_id = 25 AND source_url = 'https://investor.pagaya.com/news-releases/news-release-details/pagaya-announces-closing-business-combination')
  OR (target_company_id = 606 AND source_url = 'https://www.businesswire.com/news/home/20210628005767/en/')
  OR (target_company_id = 673 AND source_url = 'https://prnewswire.com/il/news-releases/valens-semiconductor-and-ptk-acquisition-corp-announce-closing-of-business-combination-301387788.html')
  OR (target_company_id = 681 AND source_url = 'https://prnewswire.com/il/news-releases/innoviz-technologies-and-collective-growth-corporation-announce-closing-of-business-combination-820189226.html')
  OR (target_company_id = 768 AND source_url = 'https://www.nasdaq.com/press-release/etoro-announces-pricing-upsized-initial-public-offering-2025-05-13')
  OR (target_company_id = 868 AND source_url = 'https://www.businesswire.com/news/home/20250911720551/en/Via-Announces-Pricing-of-Initial-Public-Offering')
  OR (target_company_id = 886 AND source_url = 'https://www.sec.gov/Archives/edgar/data/1816696/000121390021052666/ea148791-8k_industrail.htm')
  OR (target_company_id = 906 AND source_url = 'https://www.globenewswire.com/news-release/2021/07/23/2267809/0/en/outbrain-inc-announces-pricing-of-initial-public-offering.html')
  OR (target_company_id = 962 AND source_url = 'https://www.nasdaq.com/market-activity/stocks/rvsn')
  OR (target_company_id = 963 AND source_url = 'https://www.nasdaq.com/market-activity/stocks/ceva')
  OR (target_company_id = 1 AND source_url = 'https://www.nasdaq.com/press-release/google-completes-acquisition-wiz-2026-03-11')
  OR (target_company_id = 539 AND source_url = 'https://www.intc.com/news-events/press-releases/detail/1535/intel-to-acquire-granulate')
  OR (target_company_id = 721 AND source_url = 'https://news.sap.com/2024/09/sap-completes-walkme-acquisition/')
  OR (target_company_id = 508 AND source_url = 'https://www.ergo.com/en/newsroom/media-information/2025/20250701-ergo-acquisition-next-insurance')
  OR (target_company_id = 676 AND source_url = 'https://www.sec.gov/Archives/edgar/data/1535527/000153552724000013/crwd-20240430.htm')
  OR (target_company_id = 954 AND source_url = 'https://www.businesswire.com/news/home/20250213904509/en/Mediaocean-Completes-Acquisition-of-Innovid-Creating-the-Premier-Global-Independent-Omnichannel-Ad-Tech-Platform');
UPDATE companies SET status = 'Active' WHERE id IN (1,17,24,25,508,539,605,606,673,676,681,721,768,868,886,906,954,962,963);
```
`is_unicorn` is restored by the next `recomputeCompany` of each company.

## Manual review list (not changed by this file)
- 958 **Ofer Ben-Noon startup**: hidden as unnamed. Find the company's real name, if the source has one.
- 977 **Astroscale Israel**: the Israeli unit of Astroscale (Japan), formerly Effective Space Solutions, sold to
  Kela for about $4.75M ([Dealroom](https://dealroom.co/news/178157-kela-buys-astroscale-s-israel-unit-for-4-75m-eyes-20-000-us-drones-a-mon/)).
  It is in Israel but is a corporate unit, not a startup. Left visible; suggested reason: `not a startup`.
- **Granulate**: close date not confirmed (Intel announced on 31 Mar 2022; Globes says acquired in 2022).
- **Taboola** and **Similarweb**: recorded by month (2021-06, 2021-05); the exact first trading day is not in
  the sources used.
- Portfolio-origin crypto companies (ids 931–947, e.g. RedStone, Hummingbot, StakeWise, Start9, Index Coop,
  Sovryn) are visible with HQ "Israel". They are likely not Israeli. Not checked here.
- 952 **Edikted UK** is visible. Likely not Israeli.
- Exits of hidden companies still show on the Overview "recent acquisitions" list and on Funding & Exits.
  These include "Stealth Startup", "3 Israeli startups", Arkia and Netafim. Hiding them there is a UI change
  and is not part of this PR.
