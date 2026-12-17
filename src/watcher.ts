export interface BuildWatcherOptions {
  win: Window;
  doc: Document;
  headers: string[];
  initialBuildId?: string;
  interceptNavigation: boolean;
  onMismatch: (nextBuildId: string, url?: string) => void;
  onStaleNavigate: (targetHref: string) => void;
}

export interface BuildWatcherHandle {
  isStale: () => boolean;
  destroy: () => void;
}

export function createBuildWatcher(opts: BuildWatcherOptions): BuildWatcherHandle {
  const { win, doc, headers, interceptNavigation, onMismatch, onStaleNavigate } = opts;
  let baseline = opts.initialBuildId || "";
  let stale = false;
  let origFetch: typeof win.fetch | null = null;
  let wrappedFetch: typeof win.fetch | null = null;
  let clickBound = false;

  const onClick = (e: MouseEvent): void => {
    if (!stale || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!a || a.hasAttribute("download")) return;
    const t = a.getAttribute("target");
    const href = a.getAttribute("href");
    if ((t && t !== "_self") || !href || href.startsWith("#")) return;
    try {
      const u = new URL(href, win.location?.href || "http://localhost");
      if (win.location?.origin && u.origin !== win.location.origin) return;
      if (win.location && u.pathname === win.location.pathname && u.search === win.location.search && u.hash) return;
      e.preventDefault();
      onStaleNavigate(u.toString());
    } catch {}
  };

  if (headers.length && typeof win.fetch === "function") {
    origFetch = win.fetch;
    const bound = origFetch.bind(win);
    wrappedFetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      let reqUrl: URL | null = null;
      try {
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request)?.url;
        if (raw) reqUrl = new URL(raw, win.location?.origin || "http://localhost");
      } catch {}
      return bound(input, init).then((res) => {
        if (res?.headers && (!reqUrl || !win.location?.origin || reqUrl.origin === win.location.origin)) {
          for (const h of headers) {
            const val = res.headers.get(h);
            if (!val) continue;
            if (!baseline) baseline = val;
            else if (val !== baseline && !stale) {
              stale = true;
              if (interceptNavigation && !clickBound) {
                clickBound = true;
                doc.addEventListener("click", onClick, true);
              }
              onMismatch(val, reqUrl?.toString());
            }
            break;
          }
        }
        return res;
      });
    }) as typeof win.fetch;
    win.fetch = wrappedFetch;
  }

  return {
    isStale: () => stale,
    destroy() {
      if (origFetch && win.fetch === wrappedFetch) win.fetch = origFetch;
      if (clickBound) {
        doc.removeEventListener("click", onClick, true);
        clickBound = false;
      }
    }
  };
}
