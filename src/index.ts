import {
  buildCacheBustedUrl,
  createReloadBudget,
  createSafeStorage,
  stripCacheBustParam
} from "./budget.js";
import { detectAssetElementError, detectSkew, extractErrorMessage } from "./detector.js";
import { captureFormState, restoreFormState } from "./form.js";
import { mountDefaultPrompt } from "./prompt.js";
import type {
  SkewEvent,
  SkewGuardHandle,
  SkewGuardOptions,
  SkewMatch,
  SkewSource
} from "./types.js";
import { createBuildWatcher } from "./watcher.js";

export type {
  SkewEvent,
  SkewGuardHandle,
  SkewGuardOptions,
  SkewKind,
  SkewMatch,
  SkewMatcher,
  SkewMatchInput,
  SkewMode,
  SkewPromptContext,
  SkewSource
} from "./types.js";
export { detectSkew } from "./detector.js";

const ACTIVE = new WeakMap<Window, SkewGuardHandle>();

export function initSkewGuard(options: SkewGuardOptions = {}): SkewGuardHandle {
  const win = options.window ?? (typeof window !== "undefined" ? window : undefined);
  const doc = options.document ?? win?.document ?? (typeof document !== "undefined" ? document : undefined);
  if (!win || !doc) {
    return {
      destroy: () => {},
      isStale: () => false,
      triggerRecovery: () => false,
      restoreFormState: () => 0,
      resetBudget: () => {},
      getReloadCount: () => 0
    };
  }

  ACTIVE.get(win)?.destroy();

  const preserveForm = options.preserveFormState ?? true;
  const formTtl = options.formStateTtlMs ?? 30_000;
  const mode = options.mode ?? "auto-reload";
  const prefix = options.storageKeyPrefix ?? "__skewguard__";
  const bustParam = options.cacheBustParam === undefined ? "__sg" : options.cacheBustParam;
  const now = options.now ?? Date.now;

  let sess: Storage | undefined;
  try {
    sess = win.sessionStorage;
  } catch {}
  const storage = createSafeStorage(options.storage ?? sess);
  const formKey = `${prefix}:form`;
  const budget = createReloadBudget(storage, `${prefix}:budget`, options.maxReloadsPerWindow ?? 1, options.windowMs ?? 60_000);

  let destroyed = false;
  let reloading = false;
  let stale = false;
  let promptCleanup: (() => void) | null = null;
  let domReady: (() => void) | null = null;

  stripCacheBustParam(win, bustParam);

  const performRestore = (): number => {
    const n = restoreFormState(win, doc, storage, formKey, bustParam, formTtl, now());
    if (n > 0) options.onFormRestored?.(n);
    return n;
  };

  if (preserveForm && performRestore() === 0 && storage.get(formKey) && doc.readyState === "loading") {
    domReady = () => {
      performRestore();
    };
    doc.addEventListener("DOMContentLoaded", domReady, { once: true });
  }

  const navigate = (targetHref: string, ts: number): number => {
    reloading = true;
    budget.record(ts);
    const preserved = preserveForm ? captureFormState(doc, targetHref, storage, formKey, bustParam, ts) : 0;
    const url = buildCacheBustedUrl(targetHref, bustParam, ts);
    if (options.reload) options.reload(url);
    else if (win.location?.replace) win.location.replace(url);
    else win.location?.reload?.();
    return preserved;
  };

  const showPrompt = (event: SkewEvent): void => {
    const dismiss = () => {
      promptCleanup?.();
      promptCleanup = null;
    };
    const reload = (): boolean => {
      dismiss();
      if (reloading || destroyed) return false;
      const ts = now();
      if (!budget.can(ts)) return false;
      navigate(win.location?.href || "", ts);
      return true;
    };
    if (options.onPrompt) options.onPrompt({ event, reload, dismiss });
    else promptCleanup = mountDefaultPrompt(doc, reload, dismiss);
  };

  const handleSkew = (match: SkewMatch, source: SkewSource, prevent?: () => void): boolean => {
    if (destroyed) return false;
    stale = true;
    const ts = now();
    const can = !reloading && budget.can(ts);
    const auto = mode === "auto-reload" && can;
    let preservedFields = 0;

    if (auto) {
      prevent?.();
      preservedFields = preserveForm ? captureFormState(doc, win.location?.href || "", storage, formKey, bustParam, ts) : 0;
    }

    const event: SkewEvent = {
      kind: match.kind,
      message: match.message,
      url: match.url,
      source,
      timestamp: ts,
      willReload: auto,
      budgetExhausted: !can,
      preservedFields
    };

    options.onSkewDetected?.(event);

    if (auto) {
      reloading = true;
      budget.record(ts);
      const url = buildCacheBustedUrl(win.location?.href || "", bustParam, ts);
      if (options.reload) options.reload(url);
      else if (win.location?.replace) win.location.replace(url);
      else win.location?.reload?.();
      return true;
    }

    if (!can) {
      options.onReloadBlocked?.(event);
      return false;
    }

    if (mode === "prompt") {
      prevent?.();
      showPrompt(event);
    }
    return false;
  };

  const onError = (e: Event): void => {
    const err = e as ErrorEvent;
    const ex = extractErrorMessage(err.error ?? err.message);
    const match =
      detectSkew(
        { name: ex.name, message: ex.message || err.message || "", url: ex.url || err.filename || undefined },
        options.customMatchers
      ) || detectAssetElementError(e.target, win.location?.origin || "");
    if (match) handleSkew(match, "error", () => e.preventDefault?.());
  };

  const onRejection = (e: Event): void => {
    const match = detectSkew(extractErrorMessage((e as PromiseRejectionEvent).reason), options.customMatchers);
    if (match) handleSkew(match, "unhandledrejection", () => e.preventDefault?.());
  };

  const onVite = (e: Event): void => {
    const ex = extractErrorMessage((e as CustomEvent).detail ?? (e as unknown as { payload?: unknown }).payload);
    handleSkew({ kind: "vite", message: ex.message || "vite:preloadError", url: ex.url }, "vite:preloadError", () =>
      e.preventDefault?.()
    );
  };

  const headers = options.buildIdHeader
    ? Array.isArray(options.buildIdHeader)
      ? options.buildIdHeader
      : [options.buildIdHeader]
    : [];

  const watcher = createBuildWatcher({
    win,
    doc,
    headers,
    initialBuildId: options.initialBuildId,
    interceptNavigation: options.interceptNavigationOnStale ?? headers.length > 0,
    onMismatch: (nextId, url) => {
      stale = true;
      const ts = now();
      const can = budget.can(ts);
      const event: SkewEvent = {
        kind: "build-id",
        message: `Deployment version changed to ${nextId}`,
        url,
        source: "fetch-header",
        timestamp: ts,
        willReload: false,
        budgetExhausted: !can,
        preservedFields: 0
      };
      options.onSkewDetected?.(event);
      if (mode === "prompt" && can) showPrompt(event);
    },
    onStaleNavigate: (href) => {
      const ts = now();
      if (!reloading && !destroyed && budget.can(ts)) navigate(href, ts);
    }
  });

  win.addEventListener("error", onError, true);
  win.addEventListener("unhandledrejection", onRejection);
  win.addEventListener("vite:preloadError", onVite);

  const handle: SkewGuardHandle = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      win.removeEventListener("error", onError, true);
      win.removeEventListener("unhandledrejection", onRejection);
      win.removeEventListener("vite:preloadError", onVite);
      if (domReady) doc.removeEventListener("DOMContentLoaded", domReady);
      promptCleanup?.();
      watcher.destroy();
      if (ACTIVE.get(win) === handle) ACTIVE.delete(win);
    },
    isStale: () => stale || watcher.isStale(),
    triggerRecovery: (r) =>
      handleSkew(
        { kind: r?.kind ?? "dynamic-import", message: r?.message ?? "Manual version skew recovery", url: r?.url },
        "manual"
      ),
    restoreFormState: performRestore,
    resetBudget: () => budget.reset(),
    getReloadCount: () => budget.count(now())
  };

  ACTIVE.set(win, handle);
  return handle;
}
