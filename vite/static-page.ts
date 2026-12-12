// Serves a self-contained static page (classic scripts, runtime-built image
// paths) under its own route, in dev, preview and the production build.
//
// Why not a Vite HTML input: Vite cannot bundle classic <script src> tags, so
// it leaves them pointing at files it never emits, ignores image paths built at
// runtime, and moves the page's <link rel="stylesheet"> after its inline
// <style>, changing the cascade. This plugin copies the source directory
// verbatim instead, so the built page behaves exactly like the source file.
//
// Contract for the source directory: plain browser files only. Module scripts
// (type="module") and missing local references fail the build.
import { cpSync, existsSync, readFileSync, renameSync } from "node:fs";
import { basename, join, posix, resolve } from "node:path";
import type { Connect, Plugin } from "vite";

export interface StaticPageOptions {
  /** URL segment the page is served from, e.g. "tabletop" -> ./tabletop/ */
  route: string;
  /** Directory copied verbatim, relative to the project root. */
  sourceDir: string;
  /** HTML file in sourceDir that becomes <route>/index.html. */
  entry: string;
}

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** Relative src/href references in an HTML document (query/hash stripped). */
export function localReferences(html: string): string[] {
  const refs = new Set<string>();
  for (const [, , value] of html.matchAll(/\s(src|href)\s*=\s*["']([^"']+)["']/gi)) {
    if (EXTERNAL.test(value) || value.startsWith("/") || value.includes("${")) continue;
    refs.add(value.split(/[?#]/)[0]);
  }
  return [...refs];
}

/** Problems that would make the verbatim-copied page broken once deployed. */
export function staticPageProblems(html: string, exists: (ref: string) => boolean): string[] {
  const problems: string[] = [];
  if (/<script\b[^>]*\btype\s*=\s*["']?module/i.test(html)) {
    problems.push('contains a type="module" script; module pages must be Vite inputs instead');
  }
  for (const [, value] of html.matchAll(/\s(?:src|href)\s*=\s*["'](\/[^/"'][^"']*)["']/gi)) {
    problems.push(`uses root-relative "${value}", which breaks under a subpath deployment`);
  }
  for (const ref of localReferences(html)) {
    if (!exists(ref)) problems.push(`references missing file "${ref}"`);
  }
  return problems;
}

export function staticPage({ route, sourceDir, entry }: StaticPageOptions): Plugin {
  const prefix = `/${route}`;
  let root = process.cwd();
  let outDir = "dist";

  // Trailing slash matters: the page's relative URLs resolve against it.
  const redirectBareRoute: Connect.NextHandleFunction = (req, res, next) => {
    const [path, query = ""] = (req.url ?? "").split("?");
    if (path !== prefix) return next();
    res.statusCode = 301;
    res.setHeader("Location", `${req.originalUrl?.split("?")[0] ?? path}/${query ? `?${query}` : ""}`);
    res.end();
  };

  return {
    name: "static-page",
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      const sourceUrl = "/" + posix.normalize(sourceDir.split("\\").join("/"));
      server.middlewares.use(redirectBareRoute);
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? "";
        if (url === `${prefix}/` || url.startsWith(`${prefix}/?`)) {
          req.url = `${sourceUrl}/${entry}${url.slice(prefix.length + 1)}`;
        } else if (url.startsWith(`${prefix}/`)) {
          req.url = sourceUrl + url.slice(prefix.length);
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirectBareRoute);
    },
    writeBundle() {
      const from = resolve(root, sourceDir);
      const html = readFileSync(join(from, entry), "utf8");
      const problems = staticPageProblems(html, (ref) => existsSync(resolve(from, ref)));
      if (problems.length) {
        this.error(`${sourceDir}/${entry}:\n  - ${problems.join("\n  - ")}`);
      }
      const to = join(outDir, route);
      cpSync(from, to, {
        recursive: true,
        filter: (path) => !basename(path).startsWith("."),
      });
      renameSync(join(to, entry), join(to, "index.html"));
    },
  };
}
