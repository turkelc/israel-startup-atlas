/** Logos: an SVG drawn only in white is invisible on the white logo tile. Pure rule, no network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
// logo.ts imports @/db, which opens the database: a temporary file, never data/il-finder.db.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logo-test-")), "test.db");

// QuamCore's icon (www.quamcore.com/wp-content/uploads/2025/01/fav.svg, 19 Dec 2026), shortened.
const QUAMCORE = `<svg xmlns="http://www.w3.org/2000/svg" id="Layer_1" viewBox="0 0 50 50"><path d="M0,50h50V0H0v50Z" style="fill: #fff;"></path><polygon points="25 23.1 8.6 6.7" style="fill: #fff;"></polygon><polygon points="36.1 8.2 25 16.7" style="fill: #fff;"></polygon></svg>`;

test("logo: a white-only SVG is not a logo; colours, black by default, gradients and images are", async () => {
  const { svgInvisibleOnWhite } = await import("./logo");
  assert.equal(svgInvisibleOnWhite(QUAMCORE), true, "QuamCore: every shape filled #fff");
  assert.equal(svgInvisibleOnWhite(`<svg><path fill="white" d="M0 0"/><path fill="none" stroke="#FFFFFF" d="M1 1"/></svg>`), true);
  assert.equal(svgInvisibleOnWhite(`<svg><g fill="#fff"><path d="M0 0"/></g></svg>`), true, "shapes inside a white group");
  assert.equal(svgInvisibleOnWhite(`<svg><path d="M0 0"/></svg>`), false, "no colour: black by default");
  assert.equal(svgInvisibleOnWhite(`<svg><path fill="#fff" d="M0 0"/><path d="M1 1"/></svg>`), false, "a shape with the default black fill");
  assert.equal(svgInvisibleOnWhite(`<svg><path fill="#fff" d="M0 0"/><path fill="#1a73e8" d="M1 1"/></svg>`), false, "a blue shape");
  assert.equal(svgInvisibleOnWhite(`<svg><defs><linearGradient id="g"><stop stop-color="#fff"/></linearGradient></defs><path fill="url(#g)"/></svg>`), false);
  assert.equal(svgInvisibleOnWhite(`<svg><image href="logo.png"/><path fill="#fff"/></svg>`), false);
  assert.equal(svgInvisibleOnWhite("\x89PNG binary"), false, "not an SVG");
});
