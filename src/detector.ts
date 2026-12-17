import type { SkewKind, SkewMatch, SkewMatcher, SkewMatchInput } from "./types.js";

const PATTERNS: ReadonlyArray<readonly [RegExp, SkewKind]> = [
  [/Failed to find Server Action|Server Action .* not found|UnrecognizedActionError/i, "server-action"],
  [/Failed to load chunk\b/i, "turbopack"],
  [/Loading (?:CSS )?chunk [\w.-]+ failed|ChunkLoadError/i, "webpack"],
  [/Failed to fetch dynamically imported module|Unable to preload CSS for/i, "vite"],
  [/Importing a module script failed|(?:load|JavaScript(?:-or-Wasm)?) module script.*MIME type|Strict MIME type checking/i, "safari-mime"],
  [/error loading dynamically imported module/i, "dynamic-import"]
];

const URL_RE = /(?:https?:\/\/[^\s'")\]>]+|\/[^\s'")\]>]+\.(?:m?js|css)(?:\?[^\s'")\]>]+)?)/i;
const ASSET_RE = /\.(?:m?js|css)(?:[?#]|$)/i;

export function extractErrorMessage(value: unknown): { name?: string; message: string; url?: string } {
  if (typeof value === "string") return { message: value };
  if (!value || typeof value !== "object") return { message: "" };
  const o = value as Record<string, unknown>;
  return {
    name: typeof o.name === "string" ? o.name : undefined,
    message: typeof o.message === "string" ? o.message : typeof o.reason === "string" ? o.reason : "",
    url: typeof o.request === "string" ? o.request : typeof o.filename === "string" ? o.filename : undefined
  };
}

export function detectSkew(input: SkewMatchInput, customMatchers?: SkewMatcher[]): SkewMatch | null {
  const message = input.message || "";
  const url = input.url || URL_RE.exec(message)?.[0];

  if (customMatchers) {
    for (const matcher of customMatchers) {
      const kind = matcher({ message, name: input.name, url });
      if (kind) return { kind, message, url };
    }
  }

  if (input.name === "ChunkLoadError") return { kind: "webpack", message: message || "ChunkLoadError", url };
  if (input.name === "UnrecognizedActionError") return { kind: "server-action", message: message || "UnrecognizedActionError", url };

  for (const [re, kind] of PATTERNS) {
    if (re.test(message)) return { kind, message, url };
  }
  return null;
}

export function detectAssetElementError(target: EventTarget | null, origin: string): SkewMatch | null {
  if (!target || typeof target !== "object") return null;
  const el = target as { tagName?: string; src?: string; href?: string; rel?: string; getAttribute?: (k: string) => string | null };
  const tag = (el.tagName || "").toUpperCase();
  if (tag !== "SCRIPT" && tag !== "LINK") return null;
  if (tag === "LINK") {
    const rel = (el.rel || el.getAttribute?.("rel") || "").toLowerCase();
    if (rel !== "stylesheet" && rel !== "modulepreload" && rel !== "preload") return null;
  }
  const raw = tag === "SCRIPT" ? el.src || el.getAttribute?.("src") : el.href || el.getAttribute?.("href");
  if (!raw || !ASSET_RE.test(raw)) return null;
  try {
    const u = new URL(raw, origin || "http://localhost");
    if (origin && u.origin !== origin) return null;
    return { kind: "asset-load", message: `Failed to load ${tag.toLowerCase()} asset: ${u.href}`, url: u.href };
  } catch {
    return { kind: "asset-load", message: `Failed to load ${tag.toLowerCase()} asset: ${raw}`, url: raw };
  }
}
