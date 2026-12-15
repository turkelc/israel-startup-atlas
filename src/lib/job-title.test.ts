import { test } from "node:test";
import assert from "node:assert/strict";
import * as cheerio from "cheerio";
import { cleanJobTitle, parseJobCard, samePostingLink, textPieces, unglueLocation } from "./job-title";

test("titles are trimmed (Fireblocks ' VP Product Marketing')", () => {
  assert.equal(cleanJobTitle(" VP Product Marketing"), "VP Product Marketing");
  assert.equal(cleanJobTitle("VP\\tProduct   Marketing ".replace("\\t", "\t")), "VP Product Marketing");
});

test("a location glued to a title is split off; the title is never guessed", () => {
  assert.deepEqual(unglueLocation("VP Business ApplicationsBoston, MA"), { title: "VP Business Applications", location: "Boston, MA" });
  assert.deepEqual(unglueLocation("Agent Engineer, LunaTel-Aviv, IL"), { title: "Agent Engineer, Luna", location: "Tel-Aviv, IL" });
  assert.deepEqual(unglueLocation("Senior Engineer"), { title: "Senior Engineer", location: null });
  assert.deepEqual(unglueLocation("VP Sales, EMEA"), { title: "VP Sales, EMEA", location: null }, "a title with a comma is not a place");
});

test("card pieces: the first is the title, the last place-like piece the location", () => {
  assert.deepEqual(parseJobCard(["Account Executive Mid-Market", "Consulting (Sales)", "New York, US"]), { title: "Account Executive Mid-Market", location: "New York, US" });
  assert.deepEqual(parseJobCard(["VP Business Applications", "Boston, MA"]), { title: "VP Business Applications", location: "Boston, MA" });
  assert.deepEqual(parseJobCard(["Backend Engineer", "R&D"]), { title: "Backend Engineer", location: null });
});

test("scraper pieces from HTML: blocks and touching elements split, inline words stay together", () => {
  const $ = cheerio.load(
    '<a id="a" href="/jobs/1"><div class="t">VP Business Applications</div><div class="loc">Boston, MA</div></a>' +
    '<a id="b" href="/jobs/2"><span>Account Executive Mid-Market</span><span>Consulting (Sales)</span><span>New York, US</span></a>' +
    '<a id="c" href="/jobs/3"><b>Senior</b> Engineer</a>'
  );
  assert.equal($("#a").text(), "VP Business ApplicationsBoston, MA", "the old reading glued the pieces");
  assert.deepEqual(parseJobCard(textPieces($, $("#a").get(0))), { title: "VP Business Applications", location: "Boston, MA" });
  assert.deepEqual(parseJobCard(textPieces($, $("#b").get(0))), { title: "Account Executive Mid-Market", location: "New York, US" });
  assert.deepEqual(textPieces($, $("#c").get(0)), ["Senior Engineer"]);
});

test("Corephotonics: the same career-page link in another case or with a trailing slash is one posting", () => {
  assert.equal(samePostingLink("https://corephotonics.com/careers/senior-algorithms-engineer"),
    samePostingLink("https://corephotonics.com/careers/SENIOR-algorithms-engineer/"));
  assert.equal(samePostingLink("https://a.example/jobs/1/#apply"), samePostingLink("https://a.example/jobs/1"));
  assert.notEqual(samePostingLink("https://a.example/jobs/1"), samePostingLink("https://a.example/jobs/2"));
});
