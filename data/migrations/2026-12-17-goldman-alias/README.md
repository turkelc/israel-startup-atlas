# Merge the investor "Goldman" into "Goldman Sachs" (17 Dec 2026)

**Status: not applied yet.** Data only: **no schema change**. Branch `primary-source-investors`.
The code in the PR stops new duplicates: "Goldman" now has the same investor key as "Goldman Sachs" (`INVESTOR_SHORT_NAMES`
in `src/lib/investor-key.ts`), and round verification writes investors through `resolveInvestor`. It can be merged
before or after this runs.

The ids are **production ids**, read from the live site's public API (`/api/companies/cyera`) on 17 Dec 2026:
- investor 147 `goldman-sachs` "Goldman Sachs"
- investor 1417 `goldman` "Goldman"
- round 407 (Cyera, Series G extension, 22 Sep 2026)

The local snapshot does not have investor 1417. Every statement checks both rows by `id AND slug`; it is safe to run twice.

## What happened
- Cyera's September round lists two leads, "Goldman" (1417) and "Goldman Sachs" (147). They are the same firm.
- The second-source check (`round-verify.ts`) looked investors up by slug only and created "Goldman" as a new investor.
- The investor key could not join the two either: "Goldman Sachs" is a known corporate, "Goldman" was not.

## What it changes (the same steps as `scripts/merge-investors.ts`)
- **A round with both (407):** one Goldman Sachs link is kept. It takes the lead flag and the source URLs of both links,
  and its `source_count` is updated. The "Goldman" link goes.
- **Any other round of "Goldman":** the link moves to Goldman Sachs. The preview lists them; none are expected.
- **Portfolio links of 1417:** they move to Goldman Sachs. None are expected.
- **The name keeps resolving:** `investor_aliases` gets `goldman` → 147, and aliases of 1417 move to 147.
- **Investor 1417:** deleted once nothing points at it, as `merge-investors.ts` does with a merged-away name.

## Run
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-17-goldman-alias/preview.sql
```
Check:
- 2 investor rows (147 Goldman Sachs, 1417 Goldman)
- round 407 with `is_lead` 1 and `goldman_sachs_is_lead` 0
- the other counts

If either investor row is missing or has another name, stop.
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-17-goldman-alias/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-17-goldman-alias/verify.sql
```
Expect:
- `goldman_rows 0`, `goldman_links 0`, `alias_goldman_to 147`
- round 407: one Goldman Sachs row, `is_lead 1`
- `goldman_sachs_round_links` = the preview's count + the moved links (the round-407 link is merged, not added)

Tested on a copy of the local database with the production rows recreated, run twice: same result both times.

## Undo
The merged-away record is deleted, so the undo recreates it. Run only if needed:
```sql
INSERT INTO investors (id, slug, name, type, hq_country, focus_sectors) VALUES (1417, 'goldman', 'Goldman', 'VC', '—', '[]');
DELETE FROM investor_aliases WHERE alias_key = 'goldman' AND reason = 'merge 2026-12-17';
INSERT INTO round_investors (round_id, investor_id, is_lead) VALUES (407, 1417, 1);
```
