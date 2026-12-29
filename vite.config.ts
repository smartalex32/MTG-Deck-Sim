import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { forgeLab } from "./vite/forge-lab.ts";
import { importUrl } from "./vite/import-url.ts";

// Share the catch-all isolation policy with Cloudflare, including for workers.
const policy = readFileSync(new URL("./public/_headers", import.meta.url), "utf8").split(/\r?\n\r?\n/)[0];
const headers = Object.fromEntries(policy.trim().split(/\r?\n/).slice(1).map((line) => line.trim().split(": ")));

export default defineConfig({
  server: { headers },
  preview: { headers },
  // Relative asset URLs so dist/ works from any subpath (e.g. GitHub Pages).
  base: "./",
  appType: "mpa",
  worker: { format: "es" },
  plugins: [
    react(),
    // Local helpers for the dev and preview servers. The hosted site has neither.
    forgeLab(),
    importUrl(),
  ],
});
