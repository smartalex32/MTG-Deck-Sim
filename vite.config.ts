import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { forgeLab } from "./vite/forge-lab.ts";
import { staticPage } from "./vite/static-page.ts";

export default defineConfig({
  // Relative asset URLs so dist/ works from any subpath (e.g. GitHub Pages).
  base: "./",
  // Separate pages, no client-side router: unknown URLs 404 instead of
  // silently returning the dashboard HTML.
  appType: "mpa",
  plugins: [
    react(),
    // Dashboard at ./, tabletop at ./tabletop/ (dev, preview and build).
    staticPage({ route: "tabletop", sourceDir: "src/prototypes", entry: "tabletop.prototype.html" }),
    // Local Forge runner for the Lab (dev and preview servers only).
    forgeLab(),
  ],
});
