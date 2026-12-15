/**
 * Weekly executive report in Google Slides, built from the approved release (the Release tab) only.
 *
 * Admin → Set up weekly report: creates one Drive folder and a template deck (Atlas colors; one slide per
 * layout, marked "layout:<name>" in its speaker notes) plus the hidden tabs Report Baseline and Report Data.
 * The template can be restyled freely: the code only fills {{tokens}} and replaces the {{table}} and {{chart}}
 * boxes with a table or chart of the same size.
 *
 * Each run (menu "Build weekly report now" or the Monday 09:00 trigger): verify the release, compare it with
 * last week's report baseline, copy the template, fill it, share it read-only with anyone who has the link,
 * write {url, date, batch_id} to the LATEST_REPORT named range (read by the public web app's ?view=report),
 * replace the baseline and email the link to the owner. The Monday trigger then runs the subscribers' digest
 * (app/digest.js) on its own, even if the report failed. Drive access is drive.file: only files this script
 * created.
 */
var REPORT_TZ_ = "Asia/Jerusalem";
var REPORT_LATEST_ROWS_ = ["url", "date", "batch_id"];
var REPORT_SNAPSHOT_ROW_ = 6;
var SLIDES_MIME_ = "application/vnd.google-apps.presentation";
var FOLDER_MIME_ = "application/vnd.google-apps.folder";
var ATLAS_COLORS_ = { navy: "#0B1F44", blue: "#2563EB", slate: "#475569", light: "#F1F5F9", amber: "#FEF3C7", amberText: "#92400E", white: "#FFFFFF" };

/** Admin: the Drive folder, the template deck and the two hidden tabs. Safe to re-run: existing ones are kept. */
function setupWeeklyReport() {
  withLock_("setup_weekly_report", function () {
    var props = PropertiesService.getScriptProperties();
    var folderId = props.getProperty("REPORT_FOLDER_ID");
    if (!folderId || !driveFileExists_(folderId)) {
      folderId = Drive.Files.create({ name: "Growth Signals weekly reports", mimeType: FOLDER_MIME_ }).id;
      props.setProperty("REPORT_FOLDER_ID", folderId);
    }
    var templateId = props.getProperty("REPORT_TEMPLATE_ID");
    if (!templateId || !driveFileExists_(templateId)) {
      templateId = Drive.Files.create({ name: "Growth Signals weekly report – template", mimeType: SLIDES_MIME_, parents: [folderId] }).id;
      buildTemplate_(SlidesApp.openById(templateId));
      props.setProperty("REPORT_TEMPLATE_ID", templateId);
    }
    var ss = SpreadsheetApp.getActive();
    var base = getOrCreate_(ss, TABS.reportBaseline);
    if (base.getRange("A1").getValue() !== REPORT_LATEST_ROWS_[0]) {
      base.getRange(1, 1, 3, 2).setNumberFormat("@").setValues(REPORT_LATEST_ROWS_.map(function (k) { return [k, ""]; }));
      base.getRange(REPORT_SNAPSHOT_ROW_ - 1, 1).setValue("Baseline: last report's snapshot (replaced after each report)").setFontWeight("bold");
    }
    ss.setNamedRange("LATEST_REPORT", base.getRange(1, 1, 3, 2));
    var data = getOrCreate_(ss, TABS.reportData);
    [base, data].forEach(function (sh) {
      sh.hideSheet();
      sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
      sh.protect().setDescription("Growth Signals: written by the weekly report").setWarningOnly(true);
    });
    toast_("Weekly report set up. The template deck is in the 'Growth Signals weekly reports' folder in your Drive.");
    return { details: "folder " + folderId + ", template " + templateId };
  });
}

function driveFileExists_(id) {
  try { return !Drive.Files.get(id, { fields: "id,trashed" }).trashed; } catch (e) { return false; }
}

/** Menu: build the report now. */
function buildWeeklyReport() {
  var r = runWeeklyReport_();
  toast_("Weekly report ready: " + r.url);
}

/**
 * Trigger entry point (Mondays 09:00 Israel time): the Slides report for the owner, then the subscribers' digest.
 * A failed report is reported to the owner and does not stop the digest (it then has no GTM section).
 */
function weeklyReportTrigger() {
  var gtm = null;
  try {
    gtm = runWeeklyReport_().gtm || null;
  } catch (e) {
    sendOwnerMail_("Growth Signals weekly report failed", "The weekly report stopped with an error:\n\n" + String(e && e.message ? e.message : e) +
      "\n\nThe subscribers' digest still runs, without its GTM section. See the QA & Run Logs tab.");
  }
  runWeeklyDigest_(gtm);
}

function installWeeklyReportTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "weeklyReportTrigger") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("weeklyReportTrigger").timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).inTimezone(REPORT_TZ_).create();
  log_("install_trigger", "ok", null, 0, "weeklyReportTrigger Mondays 09:00 Asia/Jerusalem");
  toast_("Weekly report installed: Mondays at 09:00 Israel time.");
}

function runWeeklyReport_() {
  var out = {};
  withLock_("weekly_report", function () {
    var props = PropertiesService.getScriptProperties();
    var folderId = props.getProperty("REPORT_FOLDER_ID"), templateId = props.getProperty("REPORT_TEMPLATE_ID");
    if (!folderId || !templateId) throw new Error("Run Growth Signals → Admin → Set up weekly report first.");

    var current = readVerifiedRelease_();
    var baseSheet = sheet_(TABS.reportBaseline);
    var baseline = AtlasReport.parseSnapshot(readSnapshotCells_(baseSheet));
    var reportDate = Utilities.formatDate(new Date(), REPORT_TZ_, "yyyy-MM-dd");
    var data = AtlasReport.weeklyReportData(current, baseline, { reportDate: reportDate, atlasBase: prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE) });
    var plan = AtlasReport.slidePlan(data);
    var charts = {};
    ["sectors", "coverage"].forEach(function (id) { charts[id] = chartImage_(id, AtlasReport.chartData(data, id)); });

    var deckId = Drive.Files.copy({ name: "Growth Signals weekly report " + reportDate, parents: [folderId] }, templateId, { fields: "id" }).id;
    renderDeck_(SlidesApp.openById(deckId), plan, charts);
    Drive.Permissions.create({ type: "anyone", role: "reader" }, deckId);
    var url = "https://docs.google.com/presentation/d/" + deckId + "/edit?usp=sharing";

    baseSheet.getRange(1, 2, 3, 1).setNumberFormat("@").setValues([[url], [reportDate], [String(current.batch_id)]]);
    writeSnapshotCells_(baseSheet, AtlasReport.snapshotCells(AtlasReport.snapshot(current, reportDate)));
    SpreadsheetApp.flush();
    sendOwnerMail_("Growth Signals weekly report " + reportDate, AtlasReport.emailText(data, url));
    out.url = url;
    out.gtm = data.meta.same_batch ? null : data.inferred; // for the subscribers' digest: only a new release
    return { rows: plan.length, details: url + " · " + AtlasReport.comparisonLine(data.meta) };
  });
  return out;
}

/** The Release tab, accepted only if approved, validated, complete and matching its checksum. */
function readVerifiedRelease_() {
  var ss = SpreadsheetApp.getActive();
  var mRange = ss.getRangeByName("RELEASE_MANIFEST"), rRange = ss.getRangeByName("RELEASE_ROWS");
  if (!mRange || !rRange) throw new Error("No published release yet.");
  var manifest = {};
  mRange.getValues().forEach(function (r) { if (r[0] !== "") manifest[String(r[0])] = String(r[1]); });
  var rows = rRange.getValues().filter(function (r) { return r[0] !== ""; }).map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), String(r[3])]; });
  if (manifest.approval_status !== "approved" || manifest.validation_status !== "passed") throw new Error("The release in the Release tab is not approved.");
  if (Number(manifest.record_count) !== rows.length) throw new Error("The release is incomplete (" + rows.length + " of " + manifest.record_count + " rows).");
  if (sha256Hex_(AtlasRelease.releaseText(rows)) !== manifest.checksum) throw new Error("The release failed its checksum. Publish it again before building a report.");
  return AtlasReport.fromRelease(manifest, rows);
}

function readSnapshotCells_(sh) {
  var n = sh.getLastRow() - REPORT_SNAPSHOT_ROW_ + 1;
  return n > 0 ? sh.getRange(REPORT_SNAPSHOT_ROW_, 1, n, 1).getValues().map(function (r) { return r[0]; }) : [];
}

function writeSnapshotCells_(sh, cells) {
  var last = sh.getLastRow();
  if (last >= REPORT_SNAPSHOT_ROW_) sh.getRange(REPORT_SNAPSHOT_ROW_, 1, last - REPORT_SNAPSHOT_ROW_ + 1, 1).clearContent();
  sh.getRange(REPORT_SNAPSHOT_ROW_, 1, cells.length, 1).setNumberFormat("@").setValues(cells.map(function (c) { return [c]; }));
}

/** A bar chart drawn in the hidden Report Data tab and exported as an image. The data stays for reference. */
function chartImage_(id, rows) {
  var sh = sheet_(TABS.reportData);
  var col = id === "sectors" ? 1 : 5;
  sh.getRange(1, col, Math.max(sh.getMaxRows(), 1), 3).clearContent();
  sh.getRange(1, col, rows.length, rows[0].length).setValues(rows.map(function (r) { return r.map(function (v) { return typeof v === "string" ? asText_(v) : v; }); }));
  sh.getCharts().forEach(function (c) { sh.removeChart(c); });
  var chart = sh.newChart().asBarChart()
    .addRange(sh.getRange(1, col, rows.length, rows[0].length))
    .setNumHeaders(1)
    .setColors([ATLAS_COLORS_.navy, ATLAS_COLORS_.blue])
    .setLegendPosition(rows[0].length > 2 ? Charts.Position.BOTTOM : Charts.Position.NONE)
    .setOption("width", 640).setOption("height", 480)
    .setPosition(1, col + 4, 0, 0)
    .build();
  sh.insertChart(chart);
  var blob = sh.getCharts()[0].getAs("image/png");
  sh.removeChart(sh.getCharts()[0]);
  return blob;
}

// -----------------------------------------------------------------------------------------------------------
// The deck

function renderDeck_(deck, plan, charts) {
  var layouts = {};
  deck.getSlides().forEach(function (s) {
    var m = notesOf_(s).match(/layout:([a-z]+)/);
    if (m) layouts[m[1]] = s;
  });
  plan.forEach(function (p) {
    var layout = layouts[p.layout];
    if (!layout) throw new Error("The template has no '" + p.layout + "' slide (speaker notes 'layout:" + p.layout + "'). Restore it or run Set up weekly report with a new template.");
    var slide = deck.appendSlide(layout);
    slide.getNotesPage().getSpeakerNotesShape().getText().setText("");
    fillSlide_(slide, p, charts);
  });
  Object.keys(layouts).forEach(function (k) { layouts[k].remove(); });
  deck.saveAndClose();
}

function notesOf_(slide) {
  try { return slide.getNotesPage().getSpeakerNotesShape().getText().asString(); } catch (e) { return ""; }
}

function fillSlide_(slide, p, charts) {
  var tokens = p.tokens || {};
  var more = p.table && p.table.more ? "+" + p.table.more + " more not shown. Full list: the Atlas /signals page." : "";
  var boxes = {};
  slide.getShapes().forEach(function (sh) {
    var t = "";
    try { t = sh.getText().asString().trim(); } catch (e) { return; }
    if (t === "{{table}}" || t === "{{chart}}") boxes[t] = sh;
  });
  Object.keys(tokens).forEach(function (k) { slide.replaceAllText("{{" + k + "}}", String(tokens[k])); });
  slide.replaceAllText("{{more}}", more);

  if (boxes["{{chart}}"]) {
    var c = boxes["{{chart}}"];
    if (p.chart && charts[p.chart]) slide.insertImage(charts[p.chart], c.getLeft(), c.getTop(), c.getWidth(), c.getHeight());
    c.remove();
  }
  if (boxes["{{table}}"]) {
    var b = boxes["{{table}}"];
    if (p.table && p.table.rows.length) insertTable_(slide, p.table, b.getLeft(), b.getTop(), b.getWidth());
    else if (p.table && p.table.empty) {
      var tb = slide.insertTextBox(p.table.empty, b.getLeft(), b.getTop(), b.getWidth(), 40);
      tb.getText().getTextStyle().setFontSize(12).setForegroundColor(ATLAS_COLORS_.slate);
    }
    b.remove();
  }
}

function insertTable_(slide, t, left, top, width) {
  var nRows = t.rows.length + 1, nCols = t.header.length;
  var table = slide.insertTable(nRows, nCols, left, top, width, nRows * 18);
  for (var r = 0; r < nRows; r++) {
    for (var c = 0; c < nCols; c++) {
      var v = r === 0 ? t.header[c] : t.rows[r - 1][c];
      var text = v && typeof v === "object" ? v.text : String(v === null || v === undefined ? "" : v);
      var cell = table.getCell(r, c);
      var range = cell.getText().setText(text || " ");
      var style = range.getTextStyle().setFontSize(r === 0 ? 9 : 8.5);
      if (r === 0) { cell.getFill().setSolidFill(ATLAS_COLORS_.navy); style.setForegroundColor(ATLAS_COLORS_.white).setBold(true); }
      else if (v && typeof v === "object" && v.url && /^https?:\/\//.test(v.url)) style.setLinkUrl(v.url);
    }
  }
  return table;
}

/** The template: one slide per layout, Atlas colors, {{tokens}} in text boxes. */
function buildTemplate_(deck) {
  var W = deck.getPageWidth(), H = deck.getPageHeight();
  var first = deck.getSlides();
  var C = ATLAS_COLORS_;
  function box(slide, text, x, y, w, h, size, color, bold) {
    var s = slide.insertTextBox(text, x, y, w, h);
    s.getText().getTextStyle().setFontSize(size).setForegroundColor(color).setBold(!!bold).setFontFamily("Arial");
    return s;
  }
  function area(slide, text, x, y, w, h) {
    var s = slide.insertShape(SlidesApp.ShapeType.RECTANGLE, x, y, w, h);
    s.getFill().setSolidFill(C.light);
    s.getBorder().setTransparent();
    s.getText().setText(text).getTextStyle().setFontSize(10).setForegroundColor(C.slate);
    return s;
  }
  function newSlide(layout) {
    var s = deck.appendSlide(SlidesApp.PredefinedLayout.BLANK);
    s.getNotesPage().getSpeakerNotesShape().getText().setText("layout:" + layout + "  (used by the weekly report; keep this note and the {{tokens}})");
    return s;
  }
  function header(s) {
    box(s, "{{title}}", 30, 18, W - 60, 36, 20, C.navy, true);
    box(s, "Israel Startup Atlas · Growth Signals", W - 260, H - 26, 230, 18, 8, C.slate).getText().getParagraphStyle().setParagraphAlignment(SlidesApp.ParagraphAlignment.END);
  }

  var t = newSlide("title");
  t.getBackground().setSolidFill(C.navy);
  box(t, "{{title}}", 40, 110, W - 80, 50, 30, C.white, true);
  box(t, "{{subtitle}}", 40, 165, W - 80, 30, 18, "#BFDBFE");
  box(t, "{{release}}", 40, 230, W - 80, 22, 10, "#CBD5E1");
  box(t, "{{comparison}}", 40, 255, W - 80, 40, 10, "#CBD5E1");

  var k = newSlide("kpi");
  header(k);
  var kw = (W - 60 - 3 * 12) / 4;
  [1, 2, 3, 4].forEach(function (i) {
    var x = 30 + (i - 1) * (kw + 12);
    var bg = k.insertShape(SlidesApp.ShapeType.ROUND_RECTANGLE, x, 90, kw, 120);
    bg.getFill().setSolidFill(C.light);
    bg.getBorder().setTransparent();
    box(k, "{{kpi" + i + "_value}}", x + 10, 105, kw - 20, 40, 24, C.navy, true);
    box(k, "{{kpi" + i + "_label}}", x + 10, 150, kw - 20, 50, 10, C.slate);
  });
  box(k, "{{note}}", 30, 240, W - 60, 60, 10, C.slate);

  var tb = newSlide("table");
  header(tb);
  area(tb, "{{table}}", 30, 62, W - 60, H - 130);
  box(tb, "{{more}}", 30, H - 64, W - 60, 16, 8, C.slate);
  box(tb, "{{note}}", 30, H - 46, W - 300, 20, 8, C.slate);

  var ch = newSlide("chart");
  header(ch);
  area(ch, "{{chart}}", 30, 62, (W - 70) * 0.5, H - 130);
  area(ch, "{{table}}", 40 + (W - 70) * 0.5, 62, (W - 70) * 0.5, H - 130);
  box(ch, "{{more}}", 30, H - 64, W - 60, 16, 8, C.slate);
  box(ch, "{{note}}", 30, H - 46, W - 300, 30, 8, C.slate);

  var inf = newSlide("inferred");
  var banner = inf.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, 0, W, 14);
  banner.getFill().setSolidFill(C.amber);
  banner.getBorder().setTransparent();
  banner.getText().setText("{{banner}}").getTextStyle().setFontSize(8).setBold(true).setForegroundColor(C.amberText);
  header(inf);
  area(inf, "{{table}}", 30, 62, W - 60, H - 130);
  box(inf, "{{more}}", 30, H - 64, W - 60, 16, 8, C.slate);
  box(inf, "{{note}}", 30, H - 46, W - 300, 30, 8, C.amberText);

  var me = newSlide("method");
  header(me);
  box(me, "{{body}}", 30, 62, W - 60, H - 100, 10, C.slate);

  first.forEach(function (s) { s.remove(); });
  deck.saveAndClose();
}
