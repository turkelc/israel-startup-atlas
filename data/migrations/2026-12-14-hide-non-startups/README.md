# Hide non-startups, record sourced IPOs and acquisitions (14 Dec 2026)

**Status: not applied yet.** Data only: **no schema change**, no DELETE. Branch `data-fix-non-startups`.
The code in the PR can be merged before or after this file runs; neither depends on the other.

`fix.sql` uses **production ids** (the local snapshot's ids differ after 955). Every statement is guarded by
`id AND name`, so it does nothing if an id points at a different company. It is safe to run twice: hides only
touch rows whose `hidden_reason` is empty, and exits are inserted only if the company has none of that type.

## What it changes
### 1. Hides 30 companies (`hidden_reason`; nothing is deleted, acquisition records stay)
- `not an Israeli company`, from **board discovery**: 966 Nebius, 967 MongoDB, 968 Veracyte, 970 Figma,
  972 Astera Labs, 984 Wolt, 985 WorldQuant.
- `not an Israeli company`, from **news**:
  - 980 Oolka: Bengaluru, India ([YourStory](https://yourstory.com/2026/12/oolka-raises-45-million-series-b-led-by-bessemer-venture-partners)).
  - 983 Terra Industries: Nigeria ([ITWeb Africa](https://itweb.africa/article/nigerian-terra-industries-secures-118m-for-expansion/RgeVDvPRg1DMKJN3)).
- `not an Israeli company`, from the **Collider Ventures portfolio** (an Israeli crypto fund that invests
  globally; the crawler gave every portfolio company HQ "Israel"):

  | id | Company | Where it is from | Source |
  |---|---|---|---|
  | 931 | RedStone Finance | Baar, Switzerland; founders Jakub Wojciechowski, Marcin Kazmierczak | [Dealroom](https://dealroom.co/companies/redstone/), [The Org](https://theorg.com/org/redstone-oracles) |
  | 932 | Limitless Exchange | Ukrainian-founded, New York | [Vestbee](https://vestbee.com/insights/articles/limitless-labs-raises-10-m), [Decrypt](https://decrypt.co/344982) |
  | 933 | Forta | Forta Foundation, Grand Cayman; built by OpenZeppelin and Nethermind | [CB Insights](https://www.cbinsights.com/company/forta), [Forta blog](https://forta.org/blog/introducing-forta-firewall) |
  | 937 | Hummingbot | CoinAlpha, Mountain View, California | [Built In](https://builtin.com/company/hummingbotio), [Hummingbot history](https://hummingbot.org/about/history/) |
  | 938 | StakeWise | Tallinn, Estonia | [CB Insights](https://www.cbinsights.com/company/stakewise), [boldstart](https://boldstart.vc/companies/stakewise/) |
  | 939 | Start9 | Denver, Colorado | [Start9 FAQ](https://start9.com/faq), [CB Insights](https://www.cbinsights.com/company/start9-labs/) |
  | 940 | Index Coop | DAO founded by Set Labs (San Francisco); HQ listed as Georgetown, Texas | [CB Insights](https://www.cbinsights.com/company/index-coop), [Dealroom](https://dealroom.co/companies/set-labs/) |

- `duplicate of Edikted`: 952 Edikted UK, the UK storefront (edikted.co.uk) of Edikted (id 773, visible).
  Edikted is Israeli-founded: started in Tel Aviv in 2020, HQ now in Los Angeles, office in Ramat Gan
  ([Wikipedia](https://en.wikipedia.org/wiki/Edikted), [Kveller](https://www.kveller.com/is-edikted-gen-zs-favorite-fashion-brand-israeli/)).
  "Not an Israeli company" would be wrong, so it is hidden as a duplicate instead.
- `not an Israeli company`: 917 Procore, Procore Technologies, a US company
  ([Nasdaq profile](https://www.nasdaq.com/market-activity/stocks/pcor): procore.com, North America; NYSE: PCOR).
  From the GreenSoil portfolio.
- `not a startup`: 771 Meitav, the Meitav investment house, listed on TASE. From the BRM Group portfolio.
- `pending review: portfolio company without Israel evidence`: 877 Flex (see section 4).
- `pending review: origin unknown`: 969 Interview Engineering.
- `not a company: unnamed in the source`: 956, 957, 958, 959, 960, 975, 976.
- `not a startup`: 978 Netafim, 979 Arkia. Their acquisition records stay in the table; the site no longer
  lists them because their company is hidden (code change in this PR).

### 2. Inserts 22 sourced exits (`acquisitions`, each with `source_url` and a summary that cites it)
- **16 IPOs:** JFrog, monday.com, Similarweb, Pagaya, Taboola, Valens, Innoviz, eToro, Via, Arbe, Outbrain
  (now Teads, TEAD), Rail Vision, Ceva, **Playtika (PLTK), RadCom (RDCM), NextFerm (TASE)**. Rail Vision,
  Ceva and RadCom use their Nasdaq listing pages as the source.
- **6 acquisitions:** Wiz (Google, completed 11 Mar 2026), Granulate (Intel), WalkMe (SAP), Next Insurance
  (ERGO), Flow Security (CrowdStrike), Innovid (Mediaocean).
- `price_usd` stays NULL, so valuation fields don't change. The amounts are in the summaries.

### 3. Sets status for those 22 companies exactly as `recomputeCompany` derives it
- IPO → `Public`, acquisition → `Acquired`, `is_unicorn = 0`.
- They then stop getting Growth Signals tiers, which are given only to Active companies.

### 4. Fixes Flex (877)
- **What was wrong:** the website lookup matched Flex Ltd. (flex.com), a Singapore-based manufacturer listed as
  Nasdaq: FLEX.
- **The right company:** Hanaco's own portfolio page names it: "Flex", founded in 2019, lets renters split
  monthly rent, location New York, USA, LinkedIn `getflex`
  ([hanacovc.com/companies/flex](https://hanacovc.com/companies/flex/)). getflex.com is its site.
- **Changes:**
  - website and domain → getflex.com;
  - tagline → Hanaco's description, with Hanaco's page as `tagline_source`.
- **Cleared** (everything that came from flex.com): HQ (was the default "Israel"), description, logo, Israel
  evidence, website status, and the careers board (`ats_provider` / `ats_board_token`).
- The 30 jobs already scraped from flex.com/careers stay in `job_postings`. They are never shown, because the
  company is hidden.
- Neither Hanaco nor getflex.com gives Israel evidence, so it is hidden as
  `pending review: portfolio company without Israel evidence`. It is likely `not an Israeli company`.

### 5. Clears `israel_only` for three funds that invest abroad
- Collider Ventures, Hanaco Ventures, GreenSoil Investments. The same change is in `src/db/seed-funds.ts`.
- A company in their portfolio no longer counts as Israeli because of the fund alone.
- Already-visible companies are not hidden by this. The new data-quality trend check lists them (see the review
  list).

## How the listed companies were found
Every visible `Active` company (live export of 14 Dec, 06:03 UTC) was compared with:
- **US exchanges:** the full Nasdaq stock screener lists for Nasdaq, NYSE and NYSE American (7,324 listings,
  `api.nasdaq.com/api/screener/stocks`). This covers Israeli companies incorporated anywhere, not only those
  with country "Israel" (Similarweb and Valens have no country there; JFrog, Pagaya and Via are listed as
  "United States").
  - Name match: the company's name equals the first words of the listed name.
  - Each candidate was then checked against the website in Nasdaq's company profile
    (`api.nasdaq.com/api/company/<T>/company-profile`). Only a domain match counts.
- **TASE:** the TASE entity list (`api.tase.co.il/api/content/searchentities`, 691 listed companies), using the
  same name match, checked by hand.

Results:
- **Confirmed new listings:** Playtika, RadCom, NextFerm.
- **Name collisions rejected:** for example Lumen (lumen.me vs Lumen Technologies), Brinker (restaurants),
  Spectral, Fabric, MIND, Orion, Encore.
- **Limits:**
  - A listing under a different name than ours is missed. Outbrain/Teads was caught only by the earlier list.
  - Acquisitions are not covered by an exchange list. Spectral (SpectralOps, acquired by Check Point in 2022)
    is one example; it is on the review list below.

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
- PREVIEW 1: 30 rows, `hidden_reason` empty.
- PREVIEW 2: 22 rows, all `Active`.
- PREVIEW 3: 0 rows.
- PREVIEW 5: one row, Flex on flex.com, and no company on getflex.com.
- PREVIEW 6: 3 funds with `israel_only` 1.
- PREVIEW 4: the existing acquisition rows of Arkia, Netafim and the placeholders.

**Expected checks at the end:**
- CHECK 1: 30 hidden.
- CHECK 2: 16 Public and 6 Acquired, `is_unicorn` 0.
- CHECK 3: 0.
- CHECK 4: 0.
- CHECK 5: Flex on getflex.com with HQ, logo, evidence and board empty; the 3 funds with `israel_only` 0.

If PREVIEW 2 shows a name that differs from the file, that company's statements do nothing. Tell Claude rather
than editing ids by hand.

Afterwards, refresh the Growth Signals sheet and recalculate before any release.

## Rollback
A company whose exit INSERT was skipped (it already had one) keeps that older row.
```sql
UPDATE companies SET hidden_reason = NULL WHERE id IN (771,877,917,931,932,933,937,938,939,940,952,956,957,958,959,960,966,967,968,969,970,972,975,976,978,979,980,983,984,985);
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
  OR (target_company_id = 778 AND source_url = 'https://investors.playtika.com/news-releases/news-release-details/playtika-announces-pricing-initial-public-offering/')
  OR (target_company_id = 699 AND source_url = 'https://www.nasdaq.com/market-activity/stocks/rdcm')
  OR (target_company_id = 903 AND source_url = 'https://en.globes.co.il/en/article-1001358534')
  OR (target_company_id = 1 AND source_url = 'https://www.nasdaq.com/press-release/google-completes-acquisition-wiz-2026-03-11')
  OR (target_company_id = 539 AND source_url = 'https://www.intc.com/news-events/press-releases/detail/1535/intel-to-acquire-granulate')
  OR (target_company_id = 721 AND source_url = 'https://news.sap.com/2024/09/sap-completes-walkme-acquisition/')
  OR (target_company_id = 508 AND source_url = 'https://www.ergo.com/en/newsroom/media-information/2025/20250701-ergo-acquisition-next-insurance')
  OR (target_company_id = 676 AND source_url = 'https://www.sec.gov/Archives/edgar/data/1535527/000153552724000013/crwd-20240430.htm')
  OR (target_company_id = 954 AND source_url = 'https://www.businesswire.com/news/home/20250213904509/en/Mediaocean-Completes-Acquisition-of-Innovid-Creating-the-Premier-Global-Independent-Omnichannel-Ad-Tech-Platform');
UPDATE companies SET status = 'Active' WHERE id IN (605,17,24,25,606,673,681,768,868,886,906,962,963,778,699,903,1,539,721,508,676,954);
```
Flex (877) and the three funds. These are the values in the local snapshot; compare them with your PREVIEW 5 and 6
output, which shows the production values:
```sql
UPDATE companies SET website = 'https://flex.com', domain = 'flex.com', hq_city = 'Israel',
  tagline = 'Flex is the manufacturing partner of choice for streamlined product lifecycles. From design to end of life, our end-to-end services optimize efficiency.',
  tagline_source = 'https://flex.com/', logo_url = 'https://flex.com/wp-content/uploads/2023/03/logo.svg',
  israel_evidence = 'Israel-focused fund: Hanaco Ventures portfolio', ats_provider = 'web', ats_board_token = 'https://flex.com/careers'
  WHERE id = 877 AND name = 'Flex' AND domain = 'getflex.com';
UPDATE investors SET israel_only = 1 WHERE slug IN ('collider-ventures','hanaco-ventures','greensoil-investments');
```
`is_unicorn` is restored by the next `recomputeCompany` of each company.

## Manual review list (not changed by this file)
- 958 **Ofer Ben-Noon startup**: hidden as unnamed. Find the company's real name, if the source has one.
- 977 **Astroscale Israel**: the Israeli unit of Astroscale (Japan), formerly Effective Space Solutions, sold to
  Kela for about $4.75M ([Dealroom](https://dealroom.co/news/178157-kela-buys-astroscale-s-israel-unit-for-4-75m-eyes-20-000-us-drones-a-mon/)).
  It is in Israel but is a corporate unit, not a startup. Left visible; suggested reason: `not a startup`.
- 903 **NextFerm**: marked Public by this file; it has since suspended operations and was reclassified as a
  shell company on TASE ([Globes](https://en.globes.co.il/en/article-food-tech-co-nextferm-suspends-operations-1001506800)).
- 677 **Spectral** (spectralops.io): acquired by Check Point in 2022 (not verified with a source here).
- Collider portfolio companies whose origin could not be confirmed. They stay visible:
  - 942 Ichi: DMA Labs Inc.; founders Bryan Gross and Nick Poore; no location found.
  - 943 Sovryn: founders Edan Yago and Elan Nahari; no location found.
  - 944 Grix Finance: no founder or location found.
  - 945 Ion Protocol: no founder or location found.
- Collider portfolio companies confirmed Israeli, kept visible:
  - 934 Ika: dWallet Labs, Tel Aviv ([CB Insights](https://www.cbinsights.com/company/dwallet-labs)).
  - 936 Venn Network: Ironblocks, Tel Aviv ([CoinDesk](https://dev.coindesk.com/tech/2024/10/30/venn-network-rolls-out-new-economy-for-crypto-security)).
  - 941 Xternity: Tel Aviv ([TechStartups](https://techstartups.com/2022/11/07/israeli-gaming-startup-xternity-launches-4-5-million-funding-boost-adoption-web3-games/)).
  - 946 Hats Finance: Tel Aviv ([Startupim](https://startupim.com/company/hats-finance)).
  - 947 nReach: Tel Aviv ([Startup Nation Central](https://finder.startupnationcentral.org/company_page/nreach-io)).
- **Visible companies whose only Israel evidence was Collider, Hanaco or GreenSoil** (44 in the local snapshot;
  35 stay visible after this file). The new trend check `fund_only_israel_evidence` lists them after the fund
  flags change. Examples:
  - Hanaco: Divvy, Amount, Route, Grain, Creature Comforts.
  - GreenSoil: Dealpath, Palmetto, Kaarta, Oxygen8, Qflow.

  Several are Israeli (Via, Pontera, Hyro, Speedata) and several look non-Israeli. Not hidden here: each needs a
  source.
- The other 55 funds marked `israelOnly` in `seed-funds.ts` were not re-checked.
