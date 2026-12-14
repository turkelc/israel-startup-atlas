// Local preview of the web app pages, without Apps Script: evaluates the templates the way HtmlService does and
// feeds them a release built from an Atlas source export scored with the default rules.
//   curl -s https://israel-startup-atlas.vercel.app/api/signals/source > /tmp/source.json
//   node sheets/webapp/preview.cjs /tmp/source.json /tmp/preview      -> /tmp/preview/index.html, rules.html
// Development only: the deployed web app reads the published Release tab instead.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const S = require("../src/core/scoring.js");
const D = require("../src/core/defaults.js");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const X = require("./lib/explorer.js");

const [sourceFile, outDir] = process.argv.slice(2);
if (!sourceFile || !outDir) {
  console.error("usage: node sheets/webapp/preview.cjs <source.json> <out-dir>");
  process.exit(1);
}
const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const source = JSON.parse(fs.readFileSync(sourceFile, "utf8"));
const rules = D.rules();
const batch = S.scoreBatch(source, rules, {});
const rows = R.buildRows(batch, E.buildEvents(source, batch), []);
const manifest = R.manifest({
  format_version: R.FORMAT_VERSION, batch_id: "PREVIEW", rules_version: rules.version, prompt_version: "", processed_at: batch.batch_date,
  batch_date: batch.batch_date, jobs_as_of: batch.jobs_as_of, source_data_as_of: "", source_hash: source.hash, population_size: batch.population_size,
  approval_status: "approved", approved_at: batch.batch_date, validation_status: "passed", record_count: rows.length, checksum: sha256(R.releaseText(rows)),
  rules_json: JSON.stringify(rules),
});
const payload = X.buildPayload(X.parseRelease(manifest, rows.map((r) => [r[0], r[1], String(r[2]), r[3]])), R.releaseText, sha256);
const src = path.join(__dirname, "src");
const config = { selfUrl: "rules.html#", atlasBase: "https://israel-startup-atlas.vercel.app", sourceUrl: "https://github.com/turkelc/israel-startup-atlas/tree/main/sheets" };

function render(file, data = payload, conf = config) {
  return fs.readFileSync(path.join(src, file), "utf8")
    .replace(/<\?!= include_\("([A-Za-z]+)"\) \?>/g, (_, name) => fs.readFileSync(path.join(src, name + ".html"), "utf8"))
    .replace("<?!= payloadJson ?>", () => X.jsonForHtml(data))
    .replace("<?!= configJson ?>", () => X.jsonForHtml(conf));
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), render("Index.html"));
fs.writeFileSync(path.join(outDir, "rules.html"), render("Rules.html"));
// The control panel as Code.js serves it (?view=panel), and a 300 px page that embeds it like the Atlas does.
const panelData = { ok: true, release: payload.release, rules: payload.rules };
for (const [name, custom] of [["panel.html", "1"], ["panel-unavailable.html", "0"]]) {
  const init = X.panelInit(payload.rules, { custom, rv: payload.rules.version });
  fs.writeFileSync(path.join(outDir, name), render("Panel.html", panelData, { ...config, atlasOrigin: "http://localhost:3100", init }));
}
// The panel embedded like the Atlas does: full width (desktop), phone width, and the "next release" state.
fs.writeFileSync(path.join(outDir, "panel-frame.html"), '<!DOCTYPE html><body style="margin:0;background:#eee;padding:16px;display:grid;gap:16px;grid-template-columns:1150px">' +
  '<iframe src="panel.html" style="width:1150px;height:260px;border:0;background:#fff"></iframe>' +
  '<iframe src="panel-unavailable.html" style="width:1150px;height:260px;border:0;background:#fff"></iframe>' +
  '<iframe src="panel.html" style="width:358px;height:640px;border:0;background:#fff"></iframe></body>');
