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
