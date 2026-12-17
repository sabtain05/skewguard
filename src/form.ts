import type { StorageAdapter } from "./budget.js";

interface FieldSnap {
  g: string;
  t: string;
  id: string;
  n: string;
  i: number;
  v?: string;
  c?: boolean;
  s?: string[];
}

interface FormPayload {
  r: string;
  ts: number;
  f: FieldSnap[];
}

const SKIP_TYPE_RE = /^(?:password|hidden|file|submit|button|reset|image)$/;
const SENSITIVE_AC_RE = /\b(?:cc-|one-time-code|current-password|new-password)\b/i;

function routeOf(href: string, param: string | false): string {
  try {
    const u = new URL(href);
    if (param) u.searchParams.delete(param);
    return u.pathname + u.search;
  } catch {
    return href;
  }
}

function isSensitive(el: Element): boolean {
  return (
    el.hasAttribute("data-skewguard-ignore") ||
    SENSITIVE_AC_RE.test(el.getAttribute("autocomplete") || "") ||
    (el.tagName.toUpperCase() === "INPUT" && SKIP_TYPE_RE.test(((el as HTMLInputElement).type || "text").toLowerCase()))
  );
}

function setProp(el: HTMLElement, prop: "value" | "checked", val: string | boolean): void {
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), prop);
  if (desc?.set) desc.set.call(el, val);
  else (el as unknown as Record<string, unknown>)[prop] = val;
}

function notify(el: HTMLElement, win: Window): void {
  const Ctor = (win as unknown as { Event?: typeof Event }).Event || (typeof Event === "function" ? Event : undefined);
  if (!Ctor) return;
  el.dispatchEvent(new Ctor("input", { bubbles: true }));
  el.dispatchEvent(new Ctor("change", { bubbles: true }));
}

export function captureFormState(
  doc: Document,
  href: string,
  storage: StorageAdapter,
  key: string,
  param: string | false,
  now: number
): number {
  const els = Array.from(doc.querySelectorAll("input, textarea, select")) as HTMLElement[];
  const f: FieldSnap[] = [];

  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (!el || isSensitive(el)) continue;
    const g = el.tagName.toUpperCase();
    const id = el.id || "";
    const n = el.getAttribute("name") || "";

    if (g === "INPUT") {
      const inp = el as HTMLInputElement;
      const t = (inp.type || "text").toLowerCase();
      if (t === "checkbox" || t === "radio") {
        if (inp.checked !== inp.defaultChecked) f.push({ g, t, id, n, i, c: inp.checked });
      } else if (inp.value && inp.value !== inp.defaultValue) {
        f.push({ g, t, id, n, i, v: inp.value });
      }
    } else if (g === "TEXTAREA") {
      const ta = el as HTMLTextAreaElement;
      if (ta.value && ta.value !== ta.defaultValue) f.push({ g, t: "textarea", id, n, i, v: ta.value });
    } else if (g === "SELECT") {
      const sel = el as HTMLSelectElement;
      if (sel.multiple) {
        const s = Array.from(sel.options).filter((o) => o.selected).map((o) => o.value);
        if (s.length) f.push({ g, t: "m", id, n, i, s });
      } else if (sel.value) {
        f.push({ g, t: "s", id, n, i, v: sel.value });
      }
    }
  }

  if (!f.length) {
    storage.del(key);
    return 0;
  }
  storage.set(key, JSON.stringify({ r: routeOf(href, param), ts: now, f } satisfies FormPayload));
  return f.length;
}

export function restoreFormState(
  win: Window,
  doc: Document,
  storage: StorageAdapter,
  key: string,
  param: string | false,
  ttlMs: number,
  now: number
): number {
  const raw = storage.get(key);
  if (!raw) return 0;
  let data: FormPayload;
  try {
    data = JSON.parse(raw) as FormPayload;
  } catch {
    storage.del(key);
    return 0;
  }
  if (!data || data.r !== routeOf(win.location?.href || "", param) || now - data.ts > ttlMs || !Array.isArray(data.f)) {
    storage.del(key);
    return 0;
  }

  const els = Array.from(doc.querySelectorAll("input, textarea, select")) as HTMLElement[];
  if (!els.length) return 0;

  const used = new Set<HTMLElement>();
  let count = 0;

  for (const snap of data.f) {
    const target =
      (snap.id && els.find((e) => !used.has(e) && e.id === snap.id && e.tagName.toUpperCase() === snap.g)) ||
      (snap.n &&
        els.find(
          (e) =>
            !used.has(e) &&
            e.getAttribute("name") === snap.n &&
            e.tagName.toUpperCase() === snap.g &&
            (snap.g !== "INPUT" || ((e as HTMLInputElement).type || "text").toLowerCase() === snap.t)
        )) ||
      (els[snap.i] && !used.has(els[snap.i]!) && els[snap.i]!.tagName.toUpperCase() === snap.g ? els[snap.i] : null);

    if (!target || isSensitive(target)) continue;
    used.add(target);

    if (typeof snap.c === "boolean") {
      setProp(target, "checked", snap.c);
    } else if (snap.s) {
      const set = new Set(snap.s);
      for (const o of Array.from((target as HTMLSelectElement).options)) o.selected = set.has(o.value);
    } else if (typeof snap.v === "string") {
      setProp(target, "value", snap.v);
    } else {
      continue;
    }
    notify(target, win);
    count++;
  }

  if (count > 0) storage.del(key);
  return count;
}
