import { test } from "node:test";
import assert from "node:assert/strict";
import { describesCompany, metaDescription, pageIdentityText } from "./describe";

test("a homepage that names the company belongs to it", () => {
  assert.equal(describesCompany("Legit", "https://legitsecurity.com", "Legit Security is the AI-native ASPM platform"), true);
  assert.equal(describesCompany("Marssec", "https://marssec.com", "Mars converts threat intelligence into hunts"), true);
  assert.equal(describesCompany("Elio", "https://eliolabs.com", "A Foundation Model for Physical Sensing"), true);
});

test("an acquirer's or unrelated homepage does not", () => {
  assert.equal(describesCompany("Avalor", "https://zscaler.com", "Zscaler is a leading cloud enterprise security provider"), false);
  assert.equal(describesCompany("Alien", "https://20thcenturystudios.com", "20th Century Studios"), false);
  assert.equal(describesCompany("Carbyne", "https://calcalistech.com", "CTech - Israeli tech news"), false);
});

test("meta description and identity text", () => {
  const html = `<html><head><title>Acme | Robots</title><meta name="description" content="Acme builds warehouse robots for retailers."></head></html>`;
  assert.deepEqual(metaDescription(html), { text: "Acme builds warehouse robots for retailers.", titleOnly: false });
  assert.match(pageIdentityText(html), /Acme \| Robots Acme builds/);
});

test("requireText: a taken-over domain that only carries the name in its URL does not pass", () => {
  const casino = "Best Online Casinos in Canada: Top Sites Compared";
  assert.equal(describesCompany("Oribi", "https://oribi.io", casino), true);
  assert.equal(describesCompany("Oribi", "https://oribi.io", casino, { requireText: true }), false);
  assert.equal(describesCompany("Legit", "https://legitsecurity.com", "Legit Security | ASPM", { requireText: true }), true);
});
