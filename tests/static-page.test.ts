import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { localReferences, staticPageProblems } from "../vite/static-page.ts";

test("collects relative references and skips external, root-relative and templated ones", () => {
  const html = `<link rel="stylesheet" href="a.css"><script src="b.js?v=2"></script>
    <a href="#top"></a><a href="https://x.test/y"></a><img src="data:image/png;base64,AA">
    <img src="/abs.png"><img src="\${path}">`;
  assert.deepEqual(localReferences(html), ["a.css", "b.js"]);
});

test("flags module scripts, root-relative URLs and missing files", () => {
  const html = `<script type="module" src="m.js"></script><img src="/x.png"><link href="gone.css">`;
  assert.deepEqual(staticPageProblems(html, (ref) => ref !== "gone.css"), [
    'contains a type="module" script; module pages must be Vite inputs instead',
    'uses root-relative "/x.png", which breaks under a subpath deployment',
    'references missing file "gone.css"',
  ]);
});

test("the tabletop prototype can be shipped verbatim", () => {
  const dir = resolve("src/prototypes");
  const html = readFileSync(resolve(dir, "tabletop.prototype.html"), "utf8");
  assert.deepEqual(staticPageProblems(html, (ref) => existsSync(resolve(dir, ref))), []);
});

test("tabletop prototype loads Verdigris Atlas theme and classic variant rules without ESM syntax", () => {
  const dir = resolve("src/prototypes");
  const html = readFileSync(resolve(dir, "tabletop.prototype.html"), "utf8");
  const refs = localReferences(html);
  assert.ok(refs.includes("decklab-theme.css"), "tabletop must load decklab-theme.css");
  assert.ok(refs.includes("tabletop-variant-rules.js"), "tabletop must load tabletop-variant-rules.js");
  assert.ok(refs.includes("tabletop-visual.js"), "tabletop must load tabletop-visual.js");
  assert.ok(refs.includes("tabletop-redesign.css"), "tabletop must load tabletop-redesign.css");

  for (const ref of refs.filter((r) => r.endsWith(".js"))) {
    const js = readFileSync(resolve(dir, ref), "utf8");
    assert.equal(/^\s*(?:import|export)\b/m.test(js), false, `${ref} must stay a classic script`);
  }

  const visualJs = readFileSync(resolve(dir, "tabletop-visual.js"), "utf8");
  assert.match(visualJs, /full table on desktop\/tablet/);
  assert.match(visualJs, /visible teammate hand/);
  assert.match(visualJs, /Demo: mark/);
  assert.match(visualJs, /decklab\.workspace\.preferences\.v1/);
  assert.equal(/Simulate:\s/i.test(visualJs), false, "Pinnacle demo must never use Simulate");
  assert.equal(/shared hand/i.test(visualJs), false, "Giant teammate visibility must use visible teammate hand");
});
