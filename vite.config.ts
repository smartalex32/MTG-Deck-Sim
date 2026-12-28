import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { forgeLab } from "./vite/forge-lab.ts";
import { importUrl } from "./vite/import-url.ts";

export default defineConfig({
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
