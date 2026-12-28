import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import { normalizeArchidekt, normalizeMoxfield, parseDeckUrl } from "../src/deck/remote.ts";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 8 * 1024 * 1024;

class ImportError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sameOrigin(req: IncomingMessage): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  const origin = req.headers.origin ?? req.headers.referer;
  try {
    return !origin || new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new ImportError(502, "This deck is too large to import.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new ImportError(502, "The site sent something that is not a deck.");
  }
}

export async function importFromUrl(input: string, doFetch: typeof fetch = fetch) {
  const link = parseDeckUrl(input);
  if (link?.site !== "archidekt" && link?.site !== "moxfield") throw new ImportError(400, "Only Archidekt and Moxfield deck links work here.");
  // The address is built here from the checked id, never taken from the request.
  const site = link.site === "archidekt" ? "Archidekt" : "Moxfield";
  const url = link.site === "archidekt" ? `https://archidekt.com/api/decks/${link.id}/` : `https://api2.moxfield.com/v3/decks/all/${link.id}`;
  let response: Response;
  try {
    response = await doFetch(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json", "User-Agent": "DeckLab" } });
    if (response.status === 403) throw new ImportError(502, `${site} did not let DeckLab read this deck. It may be private, or the site blocks other apps.`);
    if (response.status === 404) throw new ImportError(404, `${site} has no public deck at this link.`);
    if (!response.ok) throw new ImportError(502, `${site} answered with an error (${response.status}).`);
    const raw = await readJson(response);
    return link.site === "archidekt" ? normalizeArchidekt(raw) : normalizeMoxfield(raw);
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError(502, `Can't reach ${site} right now.`);
  }
}

export const importUrlMiddleware: Connect.NextHandleFunction = (req, res: ServerResponse, next) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/api/import-url") return next();
  const send = (status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET") return send(405, { error: "Use GET." });
  if (!sameOrigin(req)) return send(403, { error: "Cross-origin requests are not allowed." });
  importFromUrl(url.searchParams.get("url") ?? "").then(
    (deck) => send(200, deck),
    (error: unknown) => send(error instanceof ImportError ? error.status : 500, { error: error instanceof ImportError ? error.message : "Import failed." }),
  );
};

/** Local-only GET /api/import-url?url=... for `vite` and `vite preview`. The hosted site has no such endpoint. */
export function importUrl(): Plugin {
  return {
    name: "decklab-import-url",
    configureServer(server) {
      server.middlewares.use(importUrlMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(importUrlMiddleware);
    },
  };
}
