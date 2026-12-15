import { test } from "node:test";
import assert from "node:assert/strict";
import { digestFormUrl } from "./digest-form";

const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSdigestForm_123-x/viewform";

test("digestFormUrl accepts only a Google Form link", () => {
  assert.equal(digestFormUrl(FORM), FORM);
  assert.equal(digestFormUrl(`  ${FORM}\n`), FORM);
  assert.equal(digestFormUrl(FORM + "?usp=sf_link"), FORM + "?usp=sf_link");
  assert.equal(digestFormUrl(undefined), null);
  assert.equal(digestFormUrl(""), null);
  assert.equal(digestFormUrl(FORM.replace("docs.google.com", "evil.example")), null);
  assert.equal(digestFormUrl("http://docs.google.com/forms/d/e/abc/viewform"), null, "https only");
  assert.equal(digestFormUrl(FORM + "?x=<script>"), null);
  assert.equal(digestFormUrl(FORM + "#x"), null);
  assert.equal(digestFormUrl("javascript:alert(1)//https://docs.google.com/forms/d/e/a/viewform"), null);
});
