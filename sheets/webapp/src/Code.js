/**
 * Growth Signals scoring explorer: a public, read-only Apps Script web app.
 *
 * A standalone project, separate from the operations sheet's bound script on purpose. A web app that runs
 * "as me" lets any visitor call any top-level function of its project from the browser (google.script.run).
 * This project has exactly one, doGet, and its only scope is spreadsheets.readonly. Everything else ends in "_"
 * (not callable from the browser).
 *
 * Data: only the published release (named ranges RELEASE_MANIFEST and RELEASE_ROWS of the operations sheet) and
 * the latest weekly report link (named range LATEST_REPORT, for ?view=report), read
 * through the Sheets API and verified like the Atlas importer does (approved, validated, complete, checksum).
 * Drafts, Processed Signals and every other tab are never read. No writes, no Gemini, no secrets in the page.
 *
 * Script Properties: RELEASE_SHEET_ID (required), ATLAS_BASE_URL (optional).
 */
var CACHE_SECONDS_ = 6 * 3600; // CacheService maximum; a new release has a new checksum, so it is never served stale
var CHUNK_ = 90000; // CacheService allows 100 KB per value
var DEFAULT_ATLAS_ = "https://www.israelstartupatlas.com";
var SOURCE_URL_ = "https://github.com/turkelc/israel-startup-atlas/tree/main/sheets";

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.view === "report") return latestReportOutput_();
  var page = params.page === "rules" ? "Rules" : params.view === "panel" ? "Panel" : "Index";
  var t = HtmlService.createTemplateFromFile(page);
  var data = loadPayloadJson_();
  var config = { selfUrl: ScriptApp.getService().getUrl(), atlasBase: atlasBase_(), sourceUrl: SOURCE_URL_ };
  if (page === "Panel") {
    // The panel needs the rules only, not the companies; it posts weights to the Atlas origins and nowhere else.
    var payload = JSON.parse(data);
    t.payloadJson = AtlasExplorer.jsonForHtml(payload.ok ? { ok: true, release: payload.release, rules: payload.rules } : payload);
    config.atlasOrigins = AtlasExplorer.atlasOrigins(config.atlasBase);
    config.init = payload.ok ? AtlasExplorer.panelInit(payload.rules, params) : null;
  } else {
    t.payloadJson = data;
  }
  t.configJson = AtlasExplorer.jsonForHtml(config);
  var titles = { Rules: "published scoring rules", Panel: "scoring panel", Index: "customize the scoring" };
  return t.evaluate()
    .setTitle("Growth Signals for GTM Intelligence: " + titles[page])
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    // Apps Script offers only DEFAULT (same origin) or ALLOWALL; ALLOWALL is required to embed it in the Atlas.
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * ?view=report: the latest weekly report deck as JSON ({ ok, url, date, batch_id }), from the LATEST_REPORT named
 * range only. Read by the Atlas server to link the deck on /signals.
 */
function latestReportOutput_() {
  var id = PropertiesService.getScriptProperties().getProperty("RELEASE_SHEET_ID");
  var body = { ok: false };
  if (id) {
    try {
      body = AtlasExplorer.latestReport(readRange_(id, "LATEST_REPORT"));
    } catch (err) {
      console.error("latestReport: " + err); // e.g. no report yet: the range does not exist
    }
  }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

/** Template helper: <?!= include_("Styles") ?> */
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function atlasBase_() {
  return (PropertiesService.getScriptProperties().getProperty("ATLAS_BASE_URL") || DEFAULT_ATLAS_).replace(/\/$/, "");
}

/** The page data as HTML-safe JSON, from the cache when the published release has not changed. */
function loadPayloadJson_() {
  var id = PropertiesService.getScriptProperties().getProperty("RELEASE_SHEET_ID");
  if (!id) return AtlasExplorer.jsonForHtml({ ok: false, error: "The scoring explorer is not configured yet." });
  try {
    var manifest = readRange_(id, "RELEASE_MANIFEST");
    var checksum = (manifest.filter(function (r) { return r[0] === "checksum"; })[0] || [])[1];
    var cache = CacheService.getScriptCache();
    if (checksum) {
      var cached = readCache_(cache, "payload:" + checksum);
      if (cached) return cached;
    }
    var parsed = AtlasExplorer.parseRelease(manifest, readRange_(id, "RELEASE_ROWS"));
    var payload = AtlasExplorer.buildPayload(parsed, AtlasRelease.releaseText, sha256Hex_);
    var json = AtlasExplorer.jsonForHtml(payload);
    if (payload.ok) writeCache_(cache, "payload:" + payload.release.checksum, json);
    return json;
  } catch (err) {
    console.error("loadPayload: " + err); // details stay in the owner's execution log, never in the page
    return AtlasExplorer.jsonForHtml({ ok: false, error: "The published release could not be read. Please try again later." });
  }
}

function readRange_(id, name) {
  var res = Sheets.Spreadsheets.Values.get(id, name, { valueRenderOption: "UNFORMATTED_VALUE", majorDimension: "ROWS" });
  return res.values || [];
}

function readCache_(cache, key) {
  var head = cache.get(key + ":n");
  if (!head) return null;
  var n = Number(head);
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(key + ":" + i);
  var parts = cache.getAll(keys);
  var out = [];
  for (var j = 0; j < n; j++) {
    if (parts[keys[j]] === undefined || parts[keys[j]] === null) return null; // a piece expired: rebuild
    out.push(parts[keys[j]]);
  }
  return out.join("");
}

function writeCache_(cache, key, text) {
  var pieces = AtlasExplorer.chunk(text, CHUNK_);
  var values = {};
  pieces.forEach(function (p, i) { values[key + ":" + i] = p; });
  try {
    cache.putAll(values, CACHE_SECONDS_);
    cache.put(key + ":n", String(pieces.length), CACHE_SECONDS_);
  } catch (err) {
    console.warn("cache write skipped: " + err); // too large for the cache: served uncached
  }
}

function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ("0" + (b & 0xff).toString(16)).slice(-2); })
    .join("");
}
