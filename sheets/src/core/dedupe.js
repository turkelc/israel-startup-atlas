/**
 * Growth Signals core: duplicate checks before a release (the QA step). Plain JavaScript (Apps Script and Node).
 *
 * Mirrors the Atlas ingest rule (src/lib/round-dedupe.ts), which already merges clear duplicates when they come
 * in. What reaches the release and still looks like a duplicate is listed here; the QA then fails and each
 * suspect goes to the Review Queue. A suspect marked "Approved" there (not a duplicate) is no longer counted.
 *
 *   rounds: same company, at most 14 days apart (a month-only date covers its month), and compatible types:
 *           the same stage, an undisclosed or combined type, or a combined round that includes the other's stage.
 *           Different stages (a Seed and a Series A announced together) are two rounds, never suspects.
 *   jobs:   the same posting twice: the same title and place at one company, with the same apply link or read
 *           from a career page. One link with several places (Comeet lists one position per place) or one shared
 *           careers link for different titles is not a duplicate. Several ATS postings with one title are real
 *           openings (often one per place); the report shows them as one role.
 */
var AtlasDedupe = (function () {
  var DAYS = 14;
  var DAY = 86400000;

  function str(v) { return v === null || v === undefined ? "" : String(v); }
  function norm(t) { return str(t).replace(/\s+/g, " ").trim().toLowerCase(); }
  function key(t) { return norm(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }

  function span(d) {
    var m = str(d).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]) - 1;
    if (m[3]) { var t = Date.UTC(y, mo, Number(m[3])); return [t, t]; }
    return [Date.UTC(y, mo, 1), Date.UTC(y, mo + 1, 0)];
  }

  function daysApart(a, b) {
    var x = span(a), y = span(b);
    if (!x || !y) return null;
    if (x[1] < y[0]) return (y[0] - x[1]) / DAY;
    if (y[1] < x[0]) return (x[0] - y[1]) / DAY;
    return 0;
  }

  function stages(t) {
    var n = norm(t);
    return n.indexOf(" + ") === -1 ? null : n.split(" + ").map(function (s) { return s.trim(); });
  }

  /** The same logic as sameRoundKind in src/lib/round-type.ts. */
  function compatible(a, b) {
    var x = norm(a), y = norm(b);
    var loose = function (t) { return !t || t === "undisclosed" || /\band\b|\+|two rounds|expanded|venture|growth|strategic/.test(t); };
    if (loose(x) || loose(y)) return true;
    var base = function (t) {
      return t.replace(/pre-seed/, "seed").replace(/\b(extension|ext\.?|expanded|round|funding)\b/g, "")
        .replace(/(series [a-z])[-\s]?\d+$/, "$1").replace(/(series [a-z])\d$/, "$1").trim();
    };
    return base(x) === base(y);
  }

  function partOf(whole, part) {
    var s = stages(whole.round_type);
    if (!s || stages(part.round_type)) return false;
    return s.indexOf(norm(part.round_type).replace(/\s+extension$/, "")) !== -1;
  }

  /** Suspected duplicate rounds: [{ item_id, company_id, a, b, reason }]. rounds: the source export's rounds. */
  function roundSuspects(rounds) {
    var byCompany = {};
    (rounds || []).forEach(function (r) { (byCompany[r.company_id] = byCompany[r.company_id] || []).push(r); });
    var out = [];
    Object.keys(byCompany).forEach(function (cid) {
      var list = byCompany[cid].slice().sort(function (a, b) { return a.id - b.id; });
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var a = list[i], b = list[j];
          var d = daysApart(a.announced_date, b.announced_date);
          if (d === null || d > DAYS) continue;
          var reason = partOf(a, b) || partOf(b, a) ? "one is part of the other's combined round"
            : compatible(a.round_type, b.round_type) ? "same or compatible round type" : null;
          if (!reason) continue;
          out.push({ item_id: "duplicate_round:" + a.id + "-" + b.id, company_id: a.company_id, a: a, b: b,
            reason: reason + ", " + d + " day(s) apart" });
        }
      }
    });
    return out;
  }

  /** Suspected duplicate postings: [{ item_id, company_id, a, b, reason }]. jobs: the source export's jobs. */
  function jobSuspects(jobs) {
    var out = [], seen = {};
    function add(id, a, b, reason) {
      if (seen[id]) return;
      seen[id] = true;
      out.push({ item_id: id, company_id: a.company_id, a: a, b: b, reason: reason });
    }
    var byLink = {}, byTitlePlace = {};
    (jobs || []).forEach(function (j) {
      var link = str(j.apply_url).trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "");
      if (link) {
        var k1 = j.company_id + "|" + link + "|" + norm(j.title) + "|" + norm(j.location);
        if (byLink[k1]) add("duplicate_job:" + j.company_id + ":" + key(j.title) + ":" + key(j.location), byLink[k1], j, "the same posting (title, place and apply link) twice");
        else byLink[k1] = j;
      }
      if (j.source === "web") {
        var k2 = j.company_id + "|" + norm(j.title) + "|" + norm(j.location);
        if (byTitlePlace[k2]) add("duplicate_job:" + j.company_id + ":" + key(j.title) + ":" + key(j.location), byTitlePlace[k2], j, "a career-page posting with the same title and place twice");
        else byTitlePlace[k2] = j;
      }
    });
    return out;
  }

  return { DAYS: DAYS, daysApart: daysApart, compatible: compatible, roundSuspects: roundSuspects, jobSuspects: jobSuspects };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasDedupe;
