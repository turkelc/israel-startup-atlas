/**
 * Growth Signals core: the release format shared by Apps Script (writes the Release tab) and the Turso importer
 * (reads it through the Sheets API). Plain JavaScript.
 *
 * A release is a manifest (key/value) plus rows [kind, key, company_id, json]:
 *   company  key "inputs"     { company_id, slug, name, inputs }      (lets the importer recompute every score)
 *   score    key score_type   { score, tier, tier_reason, coverage, confidence, contributions, display_percentile }
 *   event    key event_id     a typed event (events.js)
 *   brief    key "brief"      { brief, facts, facts_hash, prompt_version, model, generated_at }  (approved only)
 * checksum = SHA-256 of releaseText(rows). The caller hashes (Utilities in Apps Script, crypto in Node).
 */
var AtlasRelease = (function () {
  var FORMAT_VERSION = 1;
  var MANIFEST_KEYS = ["format_version", "batch_id", "rules_version", "prompt_version", "processed_at", "batch_date",
    "jobs_as_of", "source_data_as_of", "source_hash", "population_size", "approval_status", "approved_at",
    "validation_status", "record_count", "checksum", "rules_json"];

  function buildRows(batch, events, briefs) {
    var rows = [];
    batch.companies.forEach(function (c) {
      rows.push(["company", "inputs", c.company_id, JSON.stringify({ company_id: c.company_id, slug: c.slug, name: c.name, inputs: c.inputs })]);
      Object.keys(c.scores).sort().forEach(function (k) {
        var s = c.scores[k];
        rows.push(["score", k, c.company_id, JSON.stringify({ score: s.score, tier: s.tier, tier_reason: s.tier_reason, coverage: s.coverage, coverage_label: s.coverage_label, confidence: s.confidence, contributions: s.contributions, display_percentile: s.display_percentile })]);
      });
    });
    events.forEach(function (e) { rows.push(["event", e.event_id, e.company_id, JSON.stringify(e)]); });
    (briefs || []).forEach(function (b) { rows.push(["brief", "brief", b.company_id, JSON.stringify(b)]); });
    return rows;
  }

  function releaseText(rows) {
    return rows.map(function (r) { return [r[0], r[1], r[2], r[3]].join("\t"); }).join("\n");
  }

  /** Manifest values in MANIFEST_KEYS order (checksum filled in by the caller). */
  function manifest(fields) {
    return MANIFEST_KEYS.map(function (k) { return [k, fields[k] === undefined || fields[k] === null ? "" : fields[k]]; });
  }

  return { FORMAT_VERSION: FORMAT_VERSION, MANIFEST_KEYS: MANIFEST_KEYS, buildRows: buildRows, releaseText: releaseText, manifest: manifest };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasRelease;
