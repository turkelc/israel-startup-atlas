# Duplicate rounds and job titles (branch `dedupe-rounds-jobs`)

**Status: preview only.** No schema change. The cleanup SQL comes after the preview results.

## 1. Preview (read-only)
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/preview.sql > dedupe-preview.txt
```
It lists:
- Apptor's rounds;
- every pair of rounds at one visible company that are at most 14 days apart;
- job title counts: titles with outer spaces, career-page titles glued to a place, true duplicate postings and
  same-title postings (those are kept).

Send the output back. `dedupe-preview.txt` is not committed: it is written to the repository root, so delete it
after sending.

## 2. Cleanup (to be written from the preview)
- **Rounds:** for each pair that matches the rule in `src/lib/round-dedupe.ts`, the duplicate's source,
  investors and reported figures move to the kept round (`verify_sources`, `round_investors`, `notes`). Then the
  duplicate row is deleted (Cem's decision, 15 Dec 2026). Every deleted row is listed here, with its full
  values.
- **Job titles:** `trim` on titles. Career-page titles glued to a place are fixed by the next nightly sync, which
  reads them with the new parser.
- **Same-title postings:** they stay. Each one is a real opening, often one per place, and the report shows them
  as one role.
