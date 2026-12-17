# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-17

### Added

- Universal version-skew fingerprinting (`detectSkew`) covering Webpack (`ChunkLoadError`), Turbopack / Next.js 16 (`Failed to load chunk`), Vite / Rollup (`Failed to fetch dynamically imported module` and `vite:preloadError`), Safari MIME mismatches, Firefox dynamic imports, Next.js Server Actions (`Failed to find Server Action` / `UnrecognizedActionError`), and same-origin `<script>`/`<link>` asset load failures.
- Loop-proof sliding-window reload cooldown gate backed by `sessionStorage` with automatic in-memory fallback and clean cache-busting query parameter stripping.
- Secure unsaved form state capture and restoration across hard reloads with native prototype setters and synthetic `input`/`change` dispatch for controlled framework inputs, automatically excluding passwords, hidden inputs, credit card fields, OTPs, and `data-skewguard-ignore` elements.
- Non-destructive `"prompt"` mode with both custom `onPrompt` integration and an accessible built-in floating banner.
- Passive `fetch()` build-ID header watcher (`buildIdHeader`) that detects new deployments with zero extra network requests and upgrades the next same-origin link click to a clean hard navigation.
- Dual ESM (`dist/index.mjs`) and CommonJS (`dist/index.cjs`) bundles with strict TypeScript declarations (`dist/index.d.ts`, `dist/index.d.cts`) and zero runtime dependencies.
