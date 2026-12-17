# skewguard

Zero-dependency, ~3.9 KB brotli, framework-agnostic client-side version-skew firewall that catches post-deploy `ChunkLoadError`, Turbopack, Vite, Safari MIME, and Next.js Server Action crashes and recovers safely without infinite reload loops or losing unsaved form inputs.

## Why skewguard?

Every code-split web app (Next.js, Vite, React, Vue, SvelteKit, Webpack) breaks for active tabs the instant a new deployment replaces content-hashed chunks or Server Action IDs:

- **Webpack**: `ChunkLoadError`, `Loading chunk ... failed`, `Loading CSS chunk ... failed`
- **Turbopack / Next.js 16**: `Failed to load chunk ... from module ...`
- **Vite / Rollup**: `Failed to fetch dynamically imported module`, `vite:preloadError`, `Unable to preload CSS for ...`
- **Safari & MIME mismatches**: `Importing a module script failed`, `text/html` MIME mismatch on `.js` module requests
- **Next.js Server Actions**: `Failed to find Server Action`, `UnrecognizedActionError`
- **Firefox & asset 404s**: `error loading dynamically imported module`, failed same-origin `<script>` and `<link>` loads

`skewguard` handles every signature in a single drop-in package with zero platform lock-in.

## Install

```bash
npm install skewguard
```

## Quick Start

Initialize once at your client entry point:

```ts
import { initSkewGuard } from "skewguard";

initSkewGuard({
  maxReloadsPerWindow: 1,
  windowMs: 60_000,
  preserveFormState: true,
  mode: "auto-reload",
  onSkewDetected: ({ kind, url }) => {
    analytics.track("version_skew_recovered", { kind, url });
  },
});
```

## Prompt Mode

Prefer a non-destructive update banner instead of an immediate reload:

```ts
import { initSkewGuard } from "skewguard";

initSkewGuard({
  mode: "prompt",
  preserveFormState: true,
  onPrompt: ({ event, reload, dismiss }) => {
    showToast({
      title: "New version ready",
      actionLabel: "Reload",
      onAction: () => reload(),
      onDismiss: () => dismiss(),
    });
  },
});
```

If `onPrompt` is omitted in `"prompt"` mode, `skewguard` mounts a lightweight, accessible floating banner automatically.

## Passive Build-ID Watching (Zero Extra Requests)

Inspect an existing response header (`X-Deployment-Id`, `ETag`, etc.) on same-origin `fetch()` calls. When the deployment ID changes, `skewguard` marks the tab stale and intercepts the next same-origin link click for a clean hard navigation before a chunk error can happen:

```ts
import { initSkewGuard } from "skewguard";

initSkewGuard({
  buildIdHeader: ["x-deployment-id", "etag"],
  interceptNavigationOnStale: true,
  preserveFormState: true,
});
```

## Security & Loop Guarantees

- **Loop-Proof Cooldown Gate**: Tracks reload timestamps in a sliding `sessionStorage` window (`maxReloadsPerWindow` within `windowMs`). If your origin or CDN is genuinely down, `skewguard` stops after the configured budget and calls `onReloadBlocked` so your error boundary takes over.
- **Clean Cache-Busted URLs**: Appends a cache-busting query param (`__sg`) on hard reload and automatically strips it via `history.replaceState` on the next boot.
- **Safe Form Preservation**: Snapshots dirty `<input>`, `<textarea>`, and `<select>` values before reloading and restores them via native prototype setters plus `input`/`change` events (compatible with React controlled inputs). Never stores `password`, `hidden`, `file`, credit card (`autocomplete="cc-*"`), `one-time-code`, or `data-skewguard-ignore` fields.
- **SSR & Restricted Storage Safe**: Returns a safe no-op handle in SSR environments and falls back to in-memory tracking if `sessionStorage` throws.

## API

### `initSkewGuard(options?: SkewGuardOptions): SkewGuardHandle`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `maxReloadsPerWindow` | `number` | `1` | Max automatic reloads allowed inside `windowMs` |
| `windowMs` | `number` | `60000` | Sliding cooldown window in milliseconds |
| `preserveFormState` | `boolean` | `true` | Snapshot and restore dirty form fields across reloads |
| `formStateTtlMs` | `number` | `30000` | Expiration time for saved form snapshots |
| `mode` | `"auto-reload" \| "prompt"` | `"auto-reload"` | Immediately reload or prompt the user |
| `storageKeyPrefix` | `string` | `"__skewguard__"` | Prefix for `sessionStorage` keys |
| `cacheBustParam` | `string \| false` | `"__sg"` | Query parameter used to bypass stale HTML caches |
| `buildIdHeader` | `string \| string[]` | `undefined` | Response header(s) watched passively via `fetch()` |
| `initialBuildId` | `string` | `undefined` | Optional initial build ID baseline |
| `interceptNavigationOnStale` | `boolean` | `true` (when `buildIdHeader` is set) | Upgrade next same-origin link click to a hard navigation |
| `customMatchers` | `SkewMatcher[]` | `undefined` | Custom error classifiers returning a `SkewKind` |
| `onSkewDetected` | `(event: SkewEvent) => void` | `undefined` | Called whenever version skew is detected |
| `onReloadBlocked` | `(event: SkewEvent) => void` | `undefined` | Called when reload budget is exhausted |
| `onPrompt` | `(ctx: SkewPromptContext) => void` | `undefined` | Custom UI handler for `"prompt"` mode |
| `onFormRestored` | `(count: number) => void` | `undefined` | Called after restoring saved form fields |

### Returned `SkewGuardHandle`

- `destroy(): void` — Removes all listeners, restores `window.fetch`, and unmounts any prompt banner.
- `isStale(): boolean` — Returns `true` once version skew or a build-ID change has been observed.
- `triggerRecovery(reason?): boolean` — Manually triggers budget-checked recovery.
- `restoreFormState(): number` — Manually runs form restoration (useful for lazily mounted views).
- `resetBudget(): void` — Clears the recorded reload timestamps.
- `getReloadCount(): number` — Returns the number of reloads recorded in the current window.

### `detectSkew(input, customMatchers?)`

Pure, exported classifier for normalizing arbitrary error objects into a `SkewMatch | null`.

## License

MIT

---

<strong>A Sabtain Ali production</strong>
