/**
 * "Israel Startup Weekly" in Google Slides: an outward-facing deck from the approved release (the Release tab) and
 * the Atlas week (GET /api/digest/weekly, the digest's data). See core/report.js for the content rules.
 *
 * Admin → Set up weekly report: creates one Drive folder and a template deck (Atlas colors; one slide per
 * layout, marked "layout:<name>" in its speaker notes) plus the hidden tabs Report Baseline and Report Data.
 * The template can be restyled freely: the code only fills {{tokens}} and replaces the {{table}}, {{chart}},
 * {{kpis}}, {{cards}} and {{logo}} boxes with content of the same size. A template from an older version is
 * replaced by a new one when Set up weekly report runs (the old file stays in the folder).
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
var REPORT_TEMPLATE_VERSION_ = "2";
var REPORT_LOGO_PATH_ = "/brand/logo-horizontal.png";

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
    if (!templateId || !driveFileExists_(templateId) || props.getProperty("REPORT_TEMPLATE_VERSION") !== REPORT_TEMPLATE_VERSION_) {
      templateId = Drive.Files.create({ name: "Israel Startup Weekly – template v" + REPORT_TEMPLATE_VERSION_, mimeType: SLIDES_MIME_, parents: [folderId] }).id;
      buildTemplate_(SlidesApp.openById(templateId));
      props.setProperty("REPORT_TEMPLATE_ID", templateId);
      props.setProperty("REPORT_TEMPLATE_VERSION", REPORT_TEMPLATE_VERSION_);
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
    if (props.getProperty("REPORT_TEMPLATE_VERSION") !== REPORT_TEMPLATE_VERSION_) {
      throw new Error("The report template is from an older version. Run Growth Signals → Admin → Set up weekly report once: it makes the new template.");
    }

    var current = readVerifiedRelease_();
    var baseSheet = sheet_(TABS.reportBaseline);
    var baseline = AtlasReport.parseSnapshot(readSnapshotCells_(baseSheet));
    var reportDate = Utilities.formatDate(new Date(), REPORT_TZ_, "yyyy-MM-dd");
    var atlasBase = prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE).replace(/\/$/, "");
    var weekly = fetchWeeklyDigestData_(); // the week's rounds and new postings; throws if the Atlas does not answer
    var data = AtlasReport.weeklyReportData(current, baseline, { reportDate: reportDate, atlasBase: atlasBase, weekly: weekly });
    var plan = AtlasReport.slidePlan(data);
    var charts = { sectors: chartImage_("sectors", AtlasReport.chartData(data, "sectors")) };
    var week = AtlasReport.weekLabel(data.meta);

    var deckId = Drive.Files.copy({ name: "Israel Startup Weekly – " + week, parents: [folderId] }, templateId, { fields: "id" }).id;
    renderDeck_(SlidesApp.openById(deckId), plan, charts, atlasBase + REPORT_LOGO_PATH_);
    Drive.Permissions.create({ type: "anyone", role: "reader" }, deckId);
    var url = "https://docs.google.com/presentation/d/" + deckId + "/edit?usp=sharing";

    baseSheet.getRange(1, 2, 3, 1).setNumberFormat("@").setValues([[url], [reportDate], [String(current.batch_id)]]);
    writeSnapshotCells_(baseSheet, AtlasReport.snapshotCells(AtlasReport.snapshot(current, reportDate)));
    SpreadsheetApp.flush();
    // The owner's email only (never the deck or the digest): new companies still hidden for review.
    sendOwnerMail_("Israel Startup Weekly: " + week, AtlasReport.emailText(data, url) + AtlasHealth.weeklyHiddenText(fetchHealth_()));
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
  var col = 1;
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

function renderDeck_(deck, plan, charts, logoUrl) {
  var layouts = {};
  deck.getSlides().forEach(function (s) {
    var m = notesOf_(s).match(/layout:([a-z]+)/);
    if (m) layouts[m[1]] = s;
  });
  plan.forEach(function (p) {
    var layout = layouts[p.layout];
    if (!layout) throw new Error("The template has no '" + p.layout + "' slide (speaker notes 'layout:" + p.layout + "'). Run Admin → Set up weekly report to make a new template.");
    var slide = deck.appendSlide(layout);
    slide.getNotesPage().getSpeakerNotesShape().getText().setText("");
    fillSlide_(slide, p, charts, logoUrl);
  });
  Object.keys(layouts).forEach(function (k) { layouts[k].remove(); });
  deck.saveAndClose();
}

function notesOf_(slide) {
  try { return slide.getNotesPage().getSpeakerNotesShape().getText().asString(); } catch (e) { return ""; }
}

var REPORT_BOXES_ = ["{{table}}", "{{chart}}", "{{kpis}}", "{{cards}}", "{{logo}}"];

function fillSlide_(slide, p, charts, logoUrl) {
  var tokens = p.tokens || {};
  var more = p.table && p.table.more ? "+" + p.table.more + " more." + (p.table.more_text ? " " + p.table.more_text : "") : "";
  var boxes = {};
  slide.getShapes().forEach(function (sh) {
    var t = "";
    try { t = sh.getText().asString().trim(); } catch (e) { return; }
    if (REPORT_BOXES_.indexOf(t) !== -1) boxes[t] = sh;
  });
  Object.keys(tokens).forEach(function (k) { slide.replaceAllText("{{" + k + "}}", String(tokens[k])); });
  slide.replaceAllText("{{more}}", more);
  if (p.link) linkText_(slide, p.link);

  var box = function (k, draw) {
    var b = boxes[k];
    if (!b) return;
    draw(b.getLeft(), b.getTop(), b.getWidth(), b.getHeight());
    b.remove();
  };
  box("{{logo}}", function (x, y, w, h) { if (p.logo && logoUrl) placeImage_(slide, logoUrl, x, y, w, h, "left"); });
  box("{{chart}}", function (x, y, w, h) { if (p.chart && charts[p.chart]) slide.insertImage(charts[p.chart], x, y, w, h); });
  box("{{kpis}}", function (x, y, w, h) { if (p.kpis) drawKpis_(slide, p.kpis, x, y, w, h); });
  box("{{cards}}", function (x, y, w, h) { if (p.cards) drawCards_(slide, p.cards, p.empty, x, y, w, h); });
  box("{{table}}", function (x, y, w) {
    if (p.table && p.table.rows.length) insertTable_(slide, p.table, x, y, w);
    else if (p.table && p.table.empty) note_(slide, p.table.empty, x, y, w, 40, 12);
  });
}

function note_(slide, text, x, y, w, h, size) {
  var tb = slide.insertTextBox(text, x, y, w, h);
  tb.getText().getTextStyle().setFontSize(size).setForegroundColor(ATLAS_COLORS_.slate).setFontFamily("Arial");
  return tb;
}

/** Makes every occurrence of a URL on the slide a link to it. */
function linkText_(slide, url) {
  slide.getShapes().forEach(function (sh) {
    try { sh.getText().find(url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).forEach(function (r) { r.getTextStyle().setLinkUrl(url); }); } catch (e) { /* not a text shape */ }
  });
}

/** An image from a URL, scaled to fit the box (aspect kept). Returns false when Slides cannot use it (format, size, access). */
function placeImage_(slide, url, x, y, w, h, align) {
  var img;
  try { img = slide.insertImage(url); } catch (e) { return false; }
  var iw = img.getWidth(), ih = img.getHeight();
  if (!iw || !ih) { img.remove(); return false; }
  var k = Math.min(w / iw, h / ih);
  img.setWidth(iw * k).setHeight(ih * k);
  img.setLeft(align === "left" ? x : x + (w - iw * k) / 2).setTop(y + (h - ih * k) / 2);
  return true;
}

/** A text box of styled pieces: [{ t, size, color, bold, url, newline }]. Empty pieces are skipped. */
function richBox_(slide, pieces, x, y, w, h) {
  var text = "", spans = [];
  pieces.forEach(function (p) {
    if (!p || !p.t) return;
    if (p.newline && text) text += "\n";
    spans.push({ from: text.length, to: text.length + p.t.length, p: p });
    text += p.t;
  });
  var box = slide.insertTextBox(text || " ", x, y, w, h);
  var tr = box.getText();
  tr.getTextStyle().setFontFamily("Arial").setFontSize(9).setForegroundColor(ATLAS_COLORS_.slate);
  spans.forEach(function (s) {
    var st = tr.getRange(s.from, s.to).getTextStyle();
    if (s.p.size) st.setFontSize(s.p.size);
    if (s.p.color) st.setForegroundColor(s.p.color);
    if (s.p.bold) st.setBold(true);
    if (s.p.url && /^https?:\/\//.test(s.p.url)) st.setLinkUrl(s.p.url);
  });
  return box;
}

function drawKpis_(slide, kpis, x, y, w, h) {
  var C = ATLAS_COLORS_, gap = 12, n = kpis.length, kw = (w - gap * (n - 1)) / n;
  kpis.forEach(function (k, i) {
    var left = x + i * (kw + gap);
    var bg = slide.insertShape(SlidesApp.ShapeType.ROUND_RECTANGLE, left, y, kw, h);
    bg.getFill().setSolidFill(C.light);
    bg.getBorder().setTransparent();
    richBox_(slide, [{ t: k.value, size: 26, color: C.navy, bold: true }, { t: k.label, size: 11, color: C.slate, newline: true }], left + 12, y + 14, kw - 24, h - 28);
  });
}

/** One card per funding round: logo (or an initials badge), name, one-line summary, round and amount, investors, source. */
function drawCards_(slide, cards, empty, x, y, w, h) {
  var C = ATLAS_COLORS_;
  if (!cards.length) { note_(slide, empty || "", x, y, w, 40, 13); return; }
  var gap = 8, n = AtlasReport.CARDS_PER_SLIDE, ch = (h - gap * (n - 1)) / n, L = Math.min(ch - 16, 44);
  cards.forEach(function (c, i) {
    var top = y + i * (ch + gap);
    var bg = slide.insertShape(SlidesApp.ShapeType.ROUND_RECTANGLE, x, top, w, ch);
    bg.getFill().setSolidFill(C.light);
    bg.getBorder().setTransparent();
    var lx = x + 12, ly = top + (ch - L) / 2;
    if (!(c.logo_url && placeImage_(slide, c.logo_url, lx, ly, L, L, "center"))) {
      var badge = slide.insertShape(SlidesApp.ShapeType.ELLIPSE, lx, ly, L, L);
      badge.getFill().setSolidFill(C.navy);
      badge.getBorder().setTransparent();
      badge.getText().setText(c.initials || "?").getTextStyle().setFontSize(14).setBold(true).setForegroundColor(C.white).setFontFamily("Arial");
      badge.getText().getParagraphStyle().setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
      badge.setContentAlignment(SlidesApp.ContentAlignment.MIDDLE);
    }
    var tx = lx + L + 14;
    richBox_(slide, [
      { t: c.name, size: 13, color: C.navy, bold: true, url: c.url },
      { t: "   " + c.line, size: 11, color: C.blue, bold: true },
      { t: c.tagline, size: 9.5, color: C.slate, newline: true },
      { t: c.investors, size: 9, color: C.slate, newline: true },
      { t: c.source ? (c.investors ? "   " : "") + "Source" : "", size: 9, color: C.blue, url: c.source, newline: !c.investors },
    ], tx, top + 4, x + w - tx - 10, ch - 8);
  });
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
    var bar = s.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, 0, W, 6);
    bar.getFill().setSolidFill(C.blue);
    bar.getBorder().setTransparent();
    box(s, "{{title}}", 30, 18, W - 60, 36, 20, C.navy, true);
    box(s, "Israel Startup Weekly · Israel Startup Atlas", W - 280, H - 26, 250, 18, 8, C.slate).getText().getParagraphStyle().setParagraphAlignment(SlidesApp.ParagraphAlignment.END);
  }

  var t = newSlide("title");
  t.getBackground().setSolidFill(C.white);
  var band = t.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, H - 70, W, 70);
  band.getFill().setSolidFill(C.navy);
  band.getBorder().setTransparent();
  area(t, "{{logo}}", 40, 50, 300, 60);
  box(t, "{{title}}", 40, 150, W - 80, 50, 34, C.navy, true);
  box(t, "{{subtitle}}", 40, 205, W - 80, 30, 18, C.blue);

  var k = newSlide("kpi");
  header(k);
  area(k, "{{kpis}}", 30, 90, W - 60, 120);
  box(k, "{{note}}", 30, 240, W - 60, 40, 10, C.slate);

  var cd = newSlide("cards");
  header(cd);
  area(cd, "{{cards}}", 30, 62, W - 60, H - 100);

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
  box(inf, "{{title}}", 30, 18, W - 60, 36, 20, C.navy, true);
  area(inf, "{{table}}", 30, 62, W - 60, H - 130);
  box(inf, "{{more}}", 30, H - 64, W - 60, 16, 8, C.slate);
  box(inf, "{{note}}", 30, H - 46, W - 300, 30, 8, C.amberText);

  var end = newSlide("end");
  end.getBackground().setSolidFill(C.navy);
  box(end, "Israel Startup Weekly", 40, H / 2 - 50, W - 80, 40, 24, C.white, true);
  box(end, "{{line}}", 40, H / 2, W - 80, 30, 14, "#BFDBFE");

  first.forEach(function (s) { s.remove(); });
  deck.saveAndClose();
}
