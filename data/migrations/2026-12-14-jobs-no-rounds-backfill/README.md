# Funding and sector backfill: visible companies with open jobs but no funding rounds (14 Dec 2026)

**Not applied yet.** Review this list first, then run:

    turso db shell israel-startup-atlas < data/migrations/2026-12-14-jobs-no-rounds-backfill/fix-2026-12-14-backfill.sql

No schema change. Section 1 of the file only reads; section 2 changes data in one transaction; section 3 reads again.
Safe to run twice: tested twice on a copy, and the second run changed nothing.

## What was run
- **Scope.** The 70 visible companies that had open jobs and no funding round on the live site (public
  `/api/signals/source`, 14 Dec 2026). 63 come from the local snapshot. The other 7 (Directeam, Rail Vision, Ceva,
  Cato Networks, Connecteam, VYBS, Smart Shooter) were copied into a scratch database from their public company pages.
- **Where.** Everything ran on a scratch copy of `data/il-finder.db`; the local database was not changed. Turso was
  never connected.
- **Funding history.** `scripts/backfill-history.ts` runs the existing step from `src/lib/funding-history.ts`. Each
  round must be confirmed in its own article (company named, amount within ±10%, year), and investors are kept only if
  that article names them. Rounds that could not be confirmed were dropped. Gemini: 70 calls.
- **Sectors.** `scripts/dq-sectors.ts --ids …` runs the existing step for the 21 companies in "Other": homepage
  description, keyword rules, then Gemini (1 call), and only high-confidence answers are used. Gemini in total: 71 calls.
- **Generation.** `scripts/gen-backfill-sql.ts` writes the file from the scratch copy before and after the backfill.
- **Matching.** Companies are matched by **slug** and rounds by company + source URL + date. Local ids are never used:
  Smart Shooter is 956 locally and 973 in production.
- **Guards.**
  - Funding totals, last round and valuation are set only when the company has exactly the rounds this file adds.
  - Sector and description are set only while production still has the old values, so newer data is never overwritten.

## Result
- **27 rounds for 15 companies**, each with its source: Cato Networks, Connecteam, Next Insurance, Aqua Security,
  Pagaya, Stampli, Mesh Payments, Airobotics, Pynt, Anecdotes, Metalbear, Spacial, Windward, Firefly, Fieldin.
- **1 sector:** Rail Vision → Mobility & Automotive (Gemini, high confidence, from its homepage).
- **2 descriptions from the company's own homepage:** Rail Vision and Directeam.
- **1 new investor:** Munich Re, named in its round's article.
- `history_checked_at` is set for all 70, so the nightly step does not ask Gemini about them again for 90 days.

### Rounds added (please spot-check)
Most links are Google News redirects: the round was confirmed in the headline and text found through Google News,
as in the nightly step.

| Company | Date | Round | Amount | Source |
|---|---|---|---|---|
| Pagaya | 2018-08-30 | Series B | $14M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE13MGFWOHJucy03cUlEYmgxWVZVd2lZUjFocW44MXhuNEN4WDFtSTU0ZDVhVElqdi1id1YzenNUcE82d2M2dm1RN3lkMzN2alJCemt0NGpNYm0wc0pQbnlMVkM4SnhaUmN0STc4ekx5OEFYSWdqSzRz?oc=5) |
| Pagaya | 2019-04-03 | Series C | $25M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE1NenhTV0xZSlR2X0d6UXlSY2hfLXROWkYzR3Bwb2llb1dvZVNWTlJnZWx2bWJvREhYX1BEejhuNWhCZm1HWkhtUXYwaEo1Q1NJcHlhdHc3YzB2cHVQMTEtcm9UR21pTXpTb0RMcWVfTEhNZlEwWkVn?oc=5) |
| Pynt | 2023-09-06 | Seed | $6M | [article](https://news.google.com/rss/articles/CBMiZ0FVX3lxTE5Jb1F5cDR3M0xhMXh6WFZCRW5ncDJwSWFqcjhNSC1pWmlQTGt6VEdvdmY5RDh2YTF2WC12SUw1QTNnU19PdWszOUNxMXNIQzJjQlEtMm1Ib2VyVWFZOG1QaEtuNFk2bGs?oc=5) |
| Anecdotes | 2025-04-08 | Series B extension | $30M | [article](https://news.google.com/rss/articles/CBMiaEFVX3lxTE9tc1ZFdWwtMDQ2UXhmZ3FlVzNBd25OZmFZeFlmWm9hM1ZXRlVscU14MkZ2SWgzTXh6Ym1HWlNnU1drSXdOSVNvXzQtVHFaWDhrdXZuaDh5UEg0OUl6QzhuLS1zZnNvcG0y?oc=5) |
| Next Insurance | 2019-10 | Series C | $250M | [article](https://news.google.com/rss/articles/CBMikAJBVV95cUxPVEdPZ1lhVldON2t6YzJlXzFzWVdkUWN1dW5NZnZIVlBrYlcycFNVR3JRaXdiR3NlclUtdmFfeFJzMFExcmJ5c09GaEcwaE1rOFAwcFpCc2xhLVJ2SVpsWGZ1a0pqeWkyQ0lxSlpNZHVBa0p6RGpFdllQSkpLU0pGYzJIZUlteHEwR1pEM3pla1cxc2xxRVgwS2hpclZOeExrMUxVZzJnLV9YT25pSlVMTjR0ejNPTndtckRSX1RtaU1rbmgyZ0xyZTJxLTBMRm5vVnEtNElYbHQ5TnhWMXpYU2VNR1JpNjRjWS1URHpoLXRDR1RubG9HeXNlaWFneFRBSTVmX2RFWXhCclQwVjBSeA?oc=5) |
| Next Insurance | 2020-09 | Series D | $250M | [article](https://news.google.com/rss/articles/CBMinAFBVV95cUxNS1EzWHhRWXBSb21KUUFYZlN4bDR6LUkxV1pyWFRyS1NYa2taanNETWdIcEJXeUo4VFNLTGd4ZVpOckV0bERseER2LXlCeU9mM1NWbXJJeGI0NFRRSmFuWnJTSmRDbndhcmpsR3FJUE9FSkpoSUF2R1hZNVFtY2hNNHZZVTR6TkZ5aE5pVmpXMnNqUkFGNEhWd3hSTng?oc=5) |
| Next Insurance | 2023-11 | Strategic | $265M | [article](https://news.google.com/rss/articles/CBMiZ0FVX3lxTFBVdFR1aHBZRUtpREhZcHVfXzhjQmZET1JIQ2t0M2lYYmpXcHVQazV2X1lkNURrTlhDX1FDN1A2bnNxVlRCaXNFR0pCTDZWcWJLMGxWMEdUSlBTTGZqT1c5NEZIRlJtc2c?oc=5) |
| Aqua Security | 2021-03-10 | Series E | $135M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE9Ub3lSV0hCZUw5ZzBra3E3NGZCd29pNTV6Z1BVMk93QVFQOUxGb1RCR1VkNi1TdXZkMHQ4SmZqUWpfVVZvMWVYdE9IY010c29WS3F3WmE3YWVSblRUU2pVSkdKMXI2Zk91eW9wOXJyMWVrT2ZLU1Jn?oc=5) |
| Aqua Security | 2021-11 | Strategic | undisclosed | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE5RcnJ2eUNYMm1RWk5tMnRGcUc3Uk1CeDhUcnVSYkNBSmVDMk9LcDg2ZHBURjh4VXdlMjJZWU4zekdIQWhCRjRSNjcxd3FpREZMZ2h0a0J3YmpKd2ktX1BLUnk5d1ZwZnpBN2JqdzJUWFVjSVNfcnZN?oc=5) |
| Aqua Security | 2024-01-03 | Series E | $60M | [article](https://news.google.com/rss/articles/CBMiZ0FVX3lxTE1lQUwxVjFPR18zR2xQc2lRSXZsMFBhUHZtQlM5MmRyOHhvVWUzYVFrUGZqOVBHWkFYSUpWcnNvS1dZNXJCclYzMUhvMTVWMFZNaE02R2h6LTVGdDVTSVFodmdsZVNRLVU?oc=5) |
| Metalbear | 2025-09 | Seed | $12.5M | [article](https://news.google.com/rss/articles/CBMiaEFVX3lxTE1TOWlHTVNOM0VNTmtINEJjS25yNkt3MVZvQTlfczBCT2tXUllwWUpqMi1HVjgwb3BBUDVpSzlkcjFZQWg2Qm1jOTdfZ0dYUk1YcUZfb0JzbWhnX2JqQW8xQ3FHXzdJenBY?oc=5) |
| Spacial | 2025-10-28 | Seed | $10M | [article](https://news.google.com/rss/articles/CBMiaEFVX3lxTE9icjUyZ012NkhtS1VFV3VtNEFuTmYtUmtScHFkdkg1V25YTzBQWkFtVXBMNlpTUWRLdm42ckx3RWM3Q3hUby13a2I2WEdFMWx4WHVQckZNc00yVkE3dGY2dExxb0xmVjRH?oc=5) |
| Mesh Payments | 2021-12 | Series B | $50M | [article](https://news.google.com/rss/articles/CBMiggJBVV95cUxQZzhRTzVUdjBXQnB2MWlMWjF6anR0a01GcE5KZVp4a0QwTFM3M1piRExnam9mai0wOGpxXzczSEVDQXlJM1hQeEdtOUdYeWtqZEhKWUR4dFRmQnpnQksxbHZUTkdYbHBBaFliZGZMQlNvbDJsWEpDVmZfQ3p2ZDc0NU1kQW53MTlmUU5sYTVzSnJfWUwzTG1wU2NSQWowS29xSWpZN0w5UWVVQU50TmN3eGxZRlVjSEFIQ29fNmp1ZmkxT1hpV1FON05nb3hPNm13UDhaX1BWY3NpXzdKTmh3WWRhN21mYnh1UGNodWRIUFhhMmVOeXpFVkRnSXBnOXVIU2c?oc=5) |
| Mesh Payments | 2022-09 | Series C | $60M | [article](https://news.google.com/rss/articles/CBMivAFBVV95cUxOdlNDSGxiNDQ0Uk5JRGl6NWl3ZDBOajJuSlh3VWNIdm9qNjNpX2NaVGdFLVVZYWxQV1dtX2pOYkpfeXlMVXdhZk5jNzh3TFdsR2NXdGFqZVZrRVZiaGRjODRnb3NGckREMHE1cmpVU1M0WmYycjJiMmQ5R05Id2VtanFjclloVGMzVVpjZ3FFV1lNOWV2b21udTk3eXM3eGNYaHFmT29JbjdPQWNUdFlycU1TTDZFVHdaeVZpZg?oc=5) |
| Windward | 2013-11-06 | Series A | undisclosed | [article](https://news.google.com/rss/articles/CBMitwFBVV95cUxOM0pQUHd2QklnMFQzaFBXN0l3ME9LeU9FY0RsMWxmd0thMWUyQ2Vzb3k3TkNEYjRreUVvZmhzU3JtNzdqNl9BSlRfXzl1NjVKaF8zQXNjNE9mSHBmeXQwVkhGRTZWWTZaNWlVZFBGQXpMQ19HUTB2U2lrY25USWIySjVtSzFQdEpDOEUyc240MGlLbkNCLWZFUWdxOGtVQ1g1YnFtM0wyeUVjUHlEV2poRU9GSXFHZUk?oc=5) |
| Stampli | 2021-05-12 | Series C | $50M | [article](https://news.google.com/rss/articles/CBMi1wFBVV95cUxQYlZXbWotWGlDNHZKel8zYnNneEFrc0xSRzkxT3VHcllHSWpRVVZVdmNMRGpyMEkxZGVMaVlqRmNRczI1UUpJN0t0aXFVaHlyQW0xN1FqMC1JbDI1dmdwWE9CTTVnOHVPV1dtd1hNSlhtVURIRWtUaVZGeXl6YTZ6b0JUSEI2aVc0UXF3WWhsZjZjMjNJUEJUQWFqdnBjczIycTNVZkUtR2gyUFR2aXdQejM0VlNwdVlRdWdOZ0Npb3F1WldLVVVZU3dCTEhORnduQ3FpM3diQQ?oc=5) |
| Stampli | 2023-10-03 | Series D | $61M | [article](https://news.google.com/rss/articles/CBMiaEFVX3lxTFBza1Vhdmt4cTZoZEdEd1piaXVrRnl6cDFIVTltRHJzd1IwWU1ObVZUeFloMjNwektQbFp0WTNHeG5LUzFzWG1GUFMwSW05TEgwcV9fQVUxZ1FMOEJVam51V0x6ZXU3NGlU?oc=5) |
| Airobotics | 2017-09-07 | Series C | $32.5M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE1ZY2JGLUwyQW9BYUdFazZOdUpETlVvVV8zQ1RWOHJHR0g4WkNsekUxY3hEYV9vb05la3VWMWtSX1NVZ2RWSzEwMFI2bDFZTldORWhpVGJzQVJyZEpleGpDa1ZZWWJRcWlzNEtjRlFOdUhER2JHYTlj?oc=5) |
| Airobotics | 2018-10-30 | Series D | $30M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTFBLZWZ1WWlraGxHX2kzWXBoOEJ6UFFjOXRncEdlSEJ6OWVrUE5TeWYxVHh1d3Ayek16VklKWFB1WksxNUtKeDZNMlg1UldiRExKRVl0WmJXVlFUUmlSSlYzbzlpdnd3VFJTdUpHSzZzQzRuZU1sX0Jz?oc=5) |
| Firefly | 2024-05 | Series A | $23M | [article](https://news.google.com/rss/articles/CBMiZ0FVX3lxTE9oZEN5Y0NTdDNXVTU3el82cjd5TVJfOXQ1RVdmUGFHOTdWYUl5SnF0MlB6UW1WOFRDbDBOc20xZnJDRDVQTFhHWE96cWxudU9XaHJUUXJtQkdRTlpBTGF6TkJhYlpsVzg?oc=5) |
| Fieldin | 2021-09-01 | Series B | $30M | [article](https://news.google.com/rss/articles/CBMiogFBVV95cUxPZlZwVWZfVDR0Yzh0OVdzNWNUMnc4ZUlaTEY1TTJoNWVSUkFYd3dueDdvX25NUGxfMktMd0JOR3EyZjZZZEc4VjJSNHBNNDdnTlNuZkpwNlBGbkhCbFYzSWtNRTJKaW95aVlwdjRrLUNuQUFFcC1SMjhyWVFBcVNhcWFib0VYYmhHODJvdGNFYTBPVzFXZWRUOVRDRm9sOHpJSEE?oc=5) |
| Cato Networks | 2020-11 | Series E | $130M | [article](https://news.google.com/rss/articles/CBMid0FVX3lxTE5ITUp1MUZmaldtYmpnWWllR1c5dEdjVGJpMGZRYXdBdWcxQjFaVHlpeUV4MUNPS2c3cnRaeVlCUUtsOEsyUkFTQV9KZWttcHMxYndyaDZFODJjOWsxSzMyUncwSUp3UTZabkNGYzZjYmx4QTRxZnVn?oc=5) |
| Cato Networks | 2021-10 | Series F | $200M | [article](https://www.futuriom.com/articles/news/cato-networks-scores-200-million-on-2-5-billion-valuation/2021/10) |
| Cato Networks | 2023-09 | Growth | $238M | [article](https://news.google.com/rss/articles/CBMiowFBVV95cUxPUXo1WTlwVFo0QkNXME5xVExDcVVfcGQwSGVIc0lXdWNjbmZpMlczLU52YTBzN2VNZ0V2MWVZbGo4cGFxM0lQcF8xbWRfM0U2b1RVcFg2a1JEV2Z0enhtd084TDB3UW1ZUDExMVcwQmV0VUxPQU9scFZMeVh0Nm1qMFBaZngxM2d1SDVzbURXdlBoWWpJN2ZBU1d2TUhpQk04RW1J?oc=5) |
| Cato Networks | 2025-06 | Series G | $359M | [article](https://news.google.com/rss/articles/CBMiZ0FVX3lxTE5QRmd3MEp1MThjcFpXQzI1cDlqUjJkYU5RV29Zb2lTWHhTS1Q3S2lrZEsya3lzVmhJM0U4SkNwamdiQW1WVHV4RVV6LVY5Ymg5VGdQRV9LNm5NOGRTSFdab1I2NTdZVlE?oc=5) |
| Connecteam | 2021-04-28 | Series B | $37M | [article](https://news.google.com/rss/articles/CBMi2wFBVV95cUxORUNWcEpaQ2dlekhRNS1WeUEzUFpPODFDNUdlVlNlWmpNSGlHVmtOTHNmQ1JEQ0tVbEREYnJKRmpiQkFCXzd5NVljbXk4NGZCUVRnbk9KNHNlTHBFUGdOR0lrMF9ldzlyRFRGR0U4blRuS1FwSm9ETEpWWXhyUjRiWVFuVTVtV1JCMUZ0WmE2cTE0NmoyaVU0a0RBbHZnaExEVy1WZ3ZPcGY0WVRaTERWaDFKcXVBQU5MOXdMb2RmTGZFWHQxRlRiVk9XRjBCRjUtTzVFSFZUd2hkTDA?oc=5) |
| Connecteam | 2022-03-02 | Series C | $120M | [article](https://news.google.com/rss/articles/CBMi0wFBVV95cUxOeVFYUGNfaFZxWWhOMmczUU1DU3ZZSzZFN0l0TFJvSkxERHdyeUZzbTUwcV90aV9QMDZJb1Y0YmRWeVdfdDRHUnJRT3d1SHMwVmVlWlp2cG1Ha3lWMzRRR2ZUd2NZdmdnVkhIZ01IQ3FNX2JQb0pra1dkZlhNT2FKZHo3Zld0bzV2ME5xZlNBSDJsU2FEbE5qdTZBd2tyQlRhWkFld2xXMzNRc2Zsdmdpd01mX1BoaVVHSmllUkVuS193R3M2ZUtuNzY0a0gxU1NIVTBj?oc=5) |

## Review list

### 1. Incomplete histories: totals are lower than the real funding
Only rounds confirmed in an article were added. Earlier rounds that could not be confirmed are missing, so these
totals are known to be too low:
- Cato Networks: shows $927M; Series A–D are missing.
- Next Insurance: shows $765M; Seed–B and the 2021 round are missing.
- Pagaya: public; shows $39M from Series B and C only.
- Aqua Security: Series A–D are missing. It also has two rows labeled "Series E" (2021, $135M, and 2024, $60M);
  the 2024 one may be an extension.
- Stampli, Mesh Payments, Connecteam, Airobotics: early rounds are missing.

Windward's only round is a 2013 Series A with no disclosed amount, so its stage shows as Series A. Windward was
later listed on AIM and then taken private, so check whether that stage label is acceptable.

### 2. Rounds listed but not confirmed in any source (nothing stored)
monday.com 5, Similarweb 9, Logz.io 6, Trigo Retail 5, ScyllaDB 4, Justt 4, EX.CO 4, Mend 4, Panorays 3, Lightico 3,
Ariga 2, Waltz 2, Travelier 2, Skai 2, Five Sigma 2, Corephotonics 2, Firmus 2, Sharegain 2, and 1 each for Cyata,
Zengo, Fullpath, Cymotive, Wand, Elementary Data, airev, Remedio, Hud, lizo, Ecton, Playtika, Modulight, WithVayu and
VYBS. These need a manual source if they should show funding.

22 companies had no round listed at all. Several are public or acquired, so funding data is not expected (for
example Smart Shooter, Ceva, Valens and RadCom).

### 3. Sectors still "Other" (20)
The rules found no high-confidence match, and Gemini's answer was below high confidence. Gemini's suggestion is in brackets:

| Company | Homepage | Gemini suggestion |
|---|---|---|
| Next Insurance | nextinsurance.com | FinTech (medium) |
| Metalbear | metalbear.com | Cloud & Infra (medium) |
| Ariga | ariga.io | Cloud & Infra (medium) |
| IKIDO | ikido.tech | SaaS & Productivity (medium) |
| Corephotonics | corephotonics.com | Mobility & Automotive (medium) |
| Valens | valens.com | Mobility & Automotive (medium) |
| RadCom | radcom.com | Cloud & Infra (medium) |
| Piper AI | piper-ai.com | SaaS & Productivity (medium) |
| Playtika Ltd. | playtika.com | Other (medium) |
| Modulight | modulight.com | HealthTech & Bio (medium) |
| PlaySpark | playspark.ai | Other (medium) |
| Ever | ever.co | SaaS & Productivity (low) |
| Qflow | qflow.ai | SaaS & Productivity (medium) |
| Directeam | directeam.io | Cloud & Infra (medium) |
| Ecton | ecton.io | homepage empty |
| Spotlock | spotlock.co | homepage empty |
| Ceva | none on file | no website |
| Cato Networks | none on file | no website |
| Connecteam | none on file | no website |
| VYBS | none on file | no website |

The last four were created by board discovery without a website, so the sector step cannot read a homepage for
them. A website lookup (the enrich step) or a manual sector in `SECTOR_OVERRIDES` would fix that. Each is a decision
for review; nothing was guessed.
