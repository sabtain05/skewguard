export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
  del(key: string): void;
}

export function createSafeStorage(primary?: Storage): StorageAdapter {
  const mem = new Map<string, string>();
  return {
    get(key) {
      try {
        return primary ? primary.getItem(key) : (mem.get(key) ?? null);
      } catch {
        return mem.get(key) ?? null;
      }
    },
    set(key, value) {
      try {
        if (primary) primary.setItem(key, value);
        else mem.set(key, value);
      } catch {
        mem.set(key, value);
      }
    },
    del(key) {
      try {
        primary?.removeItem(key);
      } catch {}
      mem.delete(key);
    }
  };
}

export interface ReloadBudget {
  can(now: number): boolean;
  record(now: number): void;
  count(now: number): number;
  reset(): void;
}

export function createReloadBudget(
  storage: StorageAdapter,
  key: string,
  maxReloads: number,
  windowMs: number
): ReloadBudget {
  const read = (now: number): number[] => {
    try {
      const parsed = JSON.parse(storage.get(key) || "[]");
      return Array.isArray(parsed)
        ? parsed.filter((t): t is number => typeof t === "number" && now - t < windowMs && t <= now + 5000)
        : [];
    } catch {
      return [];
    }
  };

  return {
    can: (now) => maxReloads > 0 && read(now).length < maxReloads,
    record: (now) => storage.set(key, JSON.stringify([...read(now), now])),
    count: (now) => read(now).length,
    reset: () => storage.del(key)
  };
}

export function buildCacheBustedUrl(href: string, param: string | false, stamp: number): string {
  if (!param) return href;
  try {
    const u = new URL(href);
    u.searchParams.set(param, String(stamp));
    return u.toString();
  } catch {
    return href;
  }
}

export function stripCacheBustParam(win: Window, param: string | false): void {
  if (!param || !win.location?.href || !win.history?.replaceState) return;
  try {
    const u = new URL(win.location.href);
    if (!u.searchParams.has(param)) return;
    u.searchParams.delete(param);
    win.history.replaceState(win.history.state, "", u.toString());
  } catch {}
}
