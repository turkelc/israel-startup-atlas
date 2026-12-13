/**
 * Imports an approved Growth Signals release (the sheet's Release tab) into the Atlas database.
 * Every check runs again here (src/lib/signals-import.ts); without --apply nothing is written.
 *
 *   npx tsx scripts/import-signals.ts --file release.json           preview a saved release (local database)
 *   npx tsx scripts/import-signals.ts                                preview from the sheet
 *   npx tsx scripts/import-signals.ts --apply                        import (local database unless Turso env is set)
 *   --save release.json                                              also save what was read, for the record
 *
 * Reading the sheet needs SIGNALS_SHEET_ID and GOOGLE_ACCESS_TOKEN (read-only Sheets scope; in GitHub Actions
 * from google-github-actions/auth). The access token is never printed or saved.
 */
import fs from "node:fs";
import { isRemote } from "@/db";
import { applyRelease, importContext, parseRelease, validateRelease } from "@/lib/signals-import";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] ?? null;
};

type Raw = { manifest: unknown[][]; rows: unknown[][] };

async function readSheet(): Promise<Raw> {
  const id = process.env.SIGNALS_SHEET_ID;
  const token = process.env.GOOGLE_ACCESS_TOKEN;
  if (!id || !token) throw new Error("Set SIGNALS_SHEET_ID and GOOGLE_ACCESS_TOKEN, or pass --file");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchGet` +
    "?ranges=RELEASE_MANIFEST&ranges=RELEASE_ROWS&valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS";
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Sheets API HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { valueRanges: { values?: unknown[][] }[] };
  return { manifest: body.valueRanges[0]?.values ?? [], rows: body.valueRanges[1]?.values ?? [] };
}

(async () => {
  const apply = process.argv.includes("--apply");
  const file = arg("--file");
  const raw: Raw = file ? JSON.parse(fs.readFileSync(file, "utf8")) : await readSheet();
  const save = arg("--save");
  if (save) fs.writeFileSync(save, JSON.stringify(raw));

  console.log(`Target: ${isRemote ? "Turso (production)" : "local SQLite"}${apply ? "" : " (preview, nothing is written)"}`);
  const result = validateRelease(parseRelease(raw.manifest, raw.rows), await importContext());
  console.log(result.summary);
  for (const w of result.warnings) console.log(`warning: ${w}`);
  if (!result.ok) {
    console.error(`REJECTED: ${result.errors.length} problem(s)`);
    for (const e of result.errors.slice(0, 50)) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log("All checks passed.");
  if (!apply) return;
  const n = await applyRelease(result.release!);
  console.log(`Imported in one transaction (${n} statements). Live batch: ${result.release!.manifest.batch_id}`);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
