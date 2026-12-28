import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import type { Connect, Plugin } from "vite";
import { createForgeJobManager, parseRunRequest, resolveForgeConfig, type ForgeJobManager } from "../src/forge/jobs.ts";

const MAX_BODY_BYTES = 256 * 1024;

/** Reports and errors name files on this computer. Whoever is let in needs no more than the last part of it. */
export function withoutFolders(json: string, folders: readonly string[]): string {
  return folders.reduce((text, folder) => text.replaceAll(JSON.stringify(folder).slice(1, -1), "~"), json);
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(withoutFolders(JSON.stringify(body), [process.cwd(), homedir()]));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Local-only Forge endpoints: GET /api/forge/status, POST /api/forge/runs, GET and DELETE /api/forge/runs/:id. */
function forgeLabMiddleware(manager: ForgeJobManager): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/api/forge/")) return next();
    const route = url.pathname.slice("/api/forge/".length);
    void (async () => {
      try {
        if (req.method === "GET" && route === "status") return send(res, 200, await manager.status());
        // Browsers send Origin on cross-site writes; only accept this server's own pages.
        const { origin } = req.headers;
        if (req.method !== "GET" && origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: "Cross-origin requests are not allowed." });
        if (req.method === "POST" && route === "runs") {
          const status = await manager.status();
          if (!status.ready) return send(res, 409, { error: status.problems.join(" ") });
          let body: unknown;
          try {
            body = JSON.parse(await readBody(req));
          } catch (error) {
            return send(res, 400, { error: error instanceof Error && error.message.includes("too large") ? error.message : "Request body must be JSON." });
          }
          const job = manager.start(parseRunRequest(body));
          return send(res, 202, job);
        }
        const match = /^runs\/([\w-]+)$/.exec(route);
        if (match && (req.method === "GET" || req.method === "DELETE")) {
          const job = req.method === "GET" ? manager.get(match[1]) : manager.stop(match[1]);
          return job ? send(res, 200, job) : send(res, 404, { error: "Run not found." });
        }
        send(res, 404, { error: "Unknown Forge endpoint." });
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : "Request failed." });
      }
    })();
  };
}

/** Adds the local Forge runner to `vite` dev and `vite preview`. Static builds have no endpoint. */
export function forgeLab(): Plugin {
  let manager: ForgeJobManager | null = null;
  const getManager = (root: string) => (manager ??= createForgeJobManager(resolveForgeConfig(root)));
  return {
    name: "decklab-forge-lab",
    configureServer(server) {
      server.middlewares.use(forgeLabMiddleware(getManager(server.config.root)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(forgeLabMiddleware(getManager(server.config.root)));
    },
  };
}
