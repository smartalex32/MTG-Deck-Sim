import test from "node:test";
import assert from "node:assert/strict";
import {
  STATUS_PILL_CATALOG, WORKSPACE_REGIONS, buildTabletopHref, createBrowserPreferenceStorage, initialWorkspace, isRegionVisible,
  reduceWorkspace, resolveDestinationFromHash, selectWorkspaceView, validateDisclosureRegistry, PREFERENCES_KEY,
  WORKSPACE_DESTINATIONS, DEFAULT_PREFERENCES, type PreferenceStorage, type Preferences, type DepthLevel,
} from "../src/workspace/model.ts";

function memoryStorage(initial: Preferences = DEFAULT_PREFERENCES): PreferenceStorage & { saved: Preferences[] } {
  const saved: Preferences[] = [];
  return { saved, load: () => initial, save: (p) => { saved.push(p); } };
}

test("hash routing resolves destinations, legacy aliases and unknown hashes", () => {
  assert.equal(resolveDestinationFromHash("#decks"), "decks");
  assert.equal(resolveDestinationFromHash("system"), "system");
  assert.equal(resolveDestinationFromHash("#workspace"), "home");
  assert.equal(resolveDestinationFromHash("#simulations"), "lab");
  assert.equal(resolveDestinationFromHash("#nope"), "home");
  assert.equal(resolveDestinationFromHash(""), "home");
});

test("preference storage falls back to defaults when storage throws or is corrupt", () => {
  const throwing = createBrowserPreferenceStorage({ getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
  assert.deepEqual(throwing.load(), DEFAULT_PREFERENCES);
  assert.doesNotThrow(() => throwing.save(DEFAULT_PREFERENCES));
  for (const payload of ["{not json", "42", JSON.stringify({ depth: 9, density: "x", role: "admin" })]) {
    assert.deepEqual(createBrowserPreferenceStorage({ getItem: () => payload, setItem() {} }).load(), DEFAULT_PREFERENCES);
  }
  assert.deepEqual(createBrowserPreferenceStorage(null).load(), DEFAULT_PREFERENCES);
  assert.equal(DEFAULT_PREFERENCES.depth, 2);
});

test("preference storage round-trips valid preferences", () => {
  const map = new Map<string, string>();
  const store = createBrowserPreferenceStorage({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } });
  store.save({ depth: 3, density: "compact", role: "guest" });
  assert.ok(map.has(PREFERENCES_KEY));
  assert.deepEqual(store.load(), { depth: 3, density: "compact", role: "guest" });
});

test("disclosure registry invariants hold across every destination and depth", () => {
  assert.deepEqual(validateDisclosureRegistry(), []);
  for (const r of WORKSPACE_REGIONS) {
    if (r.essential) assert.notEqual(r.minDepth, 3, r.id);
    if (r.blocking) for (const d of [1, 2, 3] as DepthLevel[]) assert.ok(isRegionVisible(r, d), `${r.id}@${d}`);
  }
  for (const dest of WORKSPACE_DESTINATIONS) {
    assert.ok(WORKSPACE_REGIONS.some((r) => r.destination === dest && isRegionVisible(r, 1)), dest);
  }
  assert.ok(validateDisclosureRegistry([{ id: "x", destination: "home", minDepth: 3, essential: true, blocking: false }]).length > 0);
  assert.ok(validateDisclosureRegistry([{ id: "y", destination: "home", minDepth: 2, essential: false, blocking: true }]).length > 0);
});

test("status pill taxonomy is the closed eight", () => {
  assert.deepEqual(STATUS_PILL_CATALOG.map((p) => p.label), [
    "In development", "Local autosave", "Sample data", "Imported report", "Planned multiplayer", "Standard · Forge fixture", "House-rule deck", "Blocking",
  ]);
  assert.ok(!JSON.stringify(STATUS_PILL_CATALOG).includes("Proposed Future Feature"));
});

test("tabletop href is relative and carries depth", () => {
  assert.equal(buildTabletopHref({ preset: "commander", depth: 3 }), "tabletop/?preset=commander&depth=3");
  assert.equal(buildTabletopHref({ preset: "six", seats: 6, depth: 1 }), "tabletop/?preset=six&seats=6&depth=1");
  assert.ok(!buildTabletopHref({ preset: "x" }).startsWith("/"));
});

test("workspace state transitions persist preferences and drive the view", () => {
  const storage = memoryStorage({ depth: 1, density: "comfort", role: "account" });
  const deps = { storage };
  let state = initialWorkspace({ storage, hash: "#simulations" });
  assert.equal(state.destination, "lab");
  assert.equal(state.depth, 1);
  state = reduceWorkspace(state, { type: "setDepth", depth: 3 }, deps);
  state = reduceWorkspace(state, { type: "setRole", role: "guest" }, deps);
  state = reduceWorkspace(state, { type: "hashChanged", hash: "#system" }, deps);
  assert.deepEqual(storage.saved.at(-1), { depth: 3, density: "comfort", role: "guest" });
  const view = selectWorkspaceView(state, deps);
  assert.equal(view.breadcrumb, "Workspace / System");
  assert.equal(view.roleLabel, "Guest preview");
  assert.equal(view.depthName, "Instrument");
  assert.equal(view.persistentPill.label, "In development");
  assert.ok(!view.roleLabel.includes("Signed in"));
  assert.ok(view.tabletopHref.endsWith("depth=3"));
  const calm = selectWorkspaceView(reduceWorkspace(state, { type: "setDepth", depth: 1 }, deps), deps);
  assert.ok(calm.visibleRegionIds.length <= view.visibleRegionIds.length);
  const before = storage.saved.length;
  reduceWorkspace(state, { type: "setDepth", depth: 9 as DepthLevel }, deps);
  assert.equal(storage.saved.length, before);
});
