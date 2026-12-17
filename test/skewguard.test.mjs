import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { detectSkew, initSkewGuard } from "../dist/index.mjs";

const require = createRequire(import.meta.url);

function createMockStorage(throwOnAccess = false) {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(k) {
      if (throwOnAccess) {
        throw new Error("SecurityError");
      }
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnAccess) {
        throw new Error("QuotaExceededError");
      }
      store.set(k, String(v));
    },
    removeItem(k) {
      if (throwOnAccess) {
        throw new Error("SecurityError");
      }
      store.delete(k);
    },
    clear() {
      store.clear();
    }
  };
}

class MockEventTarget {
  constructor() {
    this._listeners = new Map();
  }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === "boolean" ? opts : Boolean(opts && opts.capture);
    const once = typeof opts === "object" && opts !== null ? Boolean(opts.once) : false;
    const list = this._listeners.get(type) || [];
    list.push({ fn, capture, once });
    this._listeners.set(type, list);
  }
  removeEventListener(type, fn, opts) {
    const capture = typeof opts === "boolean" ? opts : Boolean(opts && opts.capture);
    const list = this._listeners.get(type) || [];
    this._listeners.set(
      type,
      list.filter((entry) => !(entry.fn === fn && entry.capture === capture))
    );
  }
  dispatchEvent(event) {
    const list = [...(this._listeners.get(event.type) || [])];
    for (const entry of list) {
      if (entry.once) {
        this.removeEventListener(event.type, entry.fn, entry.capture);
      }
      entry.fn(event);
    }
    return !event.defaultPrevented;
  }
  listenerCount(type) {
    return (this._listeners.get(type) || []).length;
  }
}

class MockElement extends MockEventTarget {
  constructor(tagName, props = {}) {
    super();
    this.tagName = tagName.toUpperCase();
    this.id = props.id || "";
    this.attrs = new Map(Object.entries(props.attrs || {}));
    this.children = [];
    this.parentNode = null;
    this.style = { cssText: "" };
    this.textContent = props.textContent || "";
    this.type = props.type || "";
    this._value = props.value ?? "";
    this.defaultValue = props.defaultValue ?? "";
    this._checked = Boolean(props.checked);
    this.defaultChecked = Boolean(props.defaultChecked);
    this.multiple = Boolean(props.multiple);
    this.options = props.options || [];
    this.src = props.src || "";
    this.href = props.href || "";
    this.rel = props.rel || "";
    this.eventsFired = [];
  }
  get value() {
    return this._value;
  }
  set value(v) {
    this._value = String(v);
  }
  get checked() {
    return this._checked;
  }
  set checked(v) {
    this._checked = Boolean(v);
  }
  getAttribute(name) {
    if (name === "id") return this.id || null;
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }
  setAttribute(name, val) {
    if (name === "id") this.id = String(val);
    this.attrs.set(name, String(val));
  }
  hasAttribute(name) {
    return this.attrs.has(name);
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    this.children = this.children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }
  closest(selector) {
    if (selector === "a[href]" && this.tagName === "A" && this.hasAttribute("href")) {
      return this;
    }
    return this.parentNode && typeof this.parentNode.closest === "function"
      ? this.parentNode.closest(selector)
      : null;
  }
  dispatchEvent(event) {
    this.eventsFired.push(event.type);
    return super.dispatchEvent(event);
  }
}

function createMockEnv(initialUrl = "https://app.example.com/checkout") {
  const storage = createMockStorage();
  const winTarget = new MockEventTarget();
  const docTarget = new MockEventTarget();
  const parsed = new URL(initialUrl);
  const replacedUrls = [];
  const fields = [];
  const body = new MockElement("body");
  let currentHref = parsed.toString();

  const location = {
    get href() {
      return currentHref;
    },
    set href(v) {
      currentHref = v;
    },
    get origin() {
      return new URL(currentHref).origin;
    },
    get pathname() {
      return new URL(currentHref).pathname;
    },
    get search() {
      return new URL(currentHref).search;
    },
    replace(url) {
      replacedUrls.push(url);
      currentHref = url;
    },
    reload() {
      replacedUrls.push(currentHref);
    }
  };

  const history = {
    state: null,
    replaceState(_state, _title, url) {
      currentHref = new URL(url, currentHref).toString();
    }
  };

  const doc = {
    readyState: "complete",
    body,
    documentElement: body,
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    dispatchEvent: docTarget.dispatchEvent.bind(docTarget),
    listenerCount: docTarget.listenerCount.bind(docTarget),
    querySelectorAll(selector) {
      if (selector === "input, textarea, select") {
        return fields;
      }
      return [];
    },
    createElement(tag) {
      return new MockElement(tag);
    },
    getElementById(id) {
      return body.children.find((c) => c.id === id) || null;
    }
  };

  const win = {
    location,
    history,
    document: doc,
    sessionStorage: storage,
    Event,
    fetch: async () => new Response("ok", { headers: {} }),
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget),
    dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
    listenerCount: winTarget.listenerCount.bind(winTarget)
  };

  return { win, doc, storage, fields, replacedUrls, body };
}

test("detectSkew normalizes Webpack, Turbopack, Vite, Safari MIME, Firefox, and Server Action errors", () => {
  assert.equal(detectSkew({ name: "ChunkLoadError", message: "Loading chunk 42 failed." })?.kind, "webpack");
  assert.equal(detectSkew({ message: "Loading CSS chunk styles-abc123 failed" })?.kind, "webpack");
  assert.equal(
    detectSkew({
      message: "Failed to load chunk /_next/static/chunks/app-9a8b.js from module /_next/static/chunks/main.js"
    })?.kind,
    "turbopack"
  );
  assert.equal(
    detectSkew({
      message: "Failed to fetch dynamically imported module: https://app.example.com/assets/Dashboard-1234.js"
    })?.kind,
    "vite"
  );
  assert.equal(detectSkew({ message: "Importing a module script failed." })?.kind, "safari-mime");
  assert.equal(
    detectSkew({
      message:
        'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".'
    })?.kind,
    "safari-mime"
  );
  assert.equal(
    detectSkew({ message: 'Failed to find Server Action "7f89ab12". This request might be from an older or newer deployment.' })?.kind,
    "server-action"
  );
  assert.equal(detectSkew({ name: "UnrecognizedActionError", message: "" })?.kind, "server-action");
  assert.equal(detectSkew({ message: "error loading dynamically imported module" })?.kind, "dynamic-import");
  assert.equal(detectSkew({ message: "TypeError: Cannot read properties of undefined" }), null);
});

test("detectSkew extracts URLs and supports customMatchers", () => {
  const match = detectSkew({
    message: "Failed to fetch dynamically imported module: https://cdn.example.com/assets/chunk-99.js"
  });
  assert.equal(match?.url, "https://cdn.example.com/assets/chunk-99.js");

  const custom = detectSkew(
    { message: "CUSTOM_DEPLOY_MISMATCH_410" },
    [({ message }) => (message.includes("CUSTOM_DEPLOY_MISMATCH") ? "build-id" : null)]
  );
  assert.equal(custom?.kind, "build-id");
});

test("loop-proof sliding-window budget stops after maxReloadsPerWindow and resets after windowMs", () => {
  const { win, doc, storage, replacedUrls } = createMockEnv("https://app.example.com/dashboard");
  let clock = 100_000;
  const detected = [];
  const blocked = [];

  const guard1 = initSkewGuard({
    window: win,
    document: doc,
    storage,
    maxReloadsPerWindow: 1,
    windowMs: 60_000,
    now: () => clock,
    onSkewDetected: (e) => detected.push(e),
    onReloadBlocked: (e) => blocked.push(e)
  });

  win.dispatchEvent({
    type: "unhandledrejection",
    reason: new Error("Failed to fetch dynamically imported module: https://app.example.com/assets/a.js"),
    preventDefault() {}
  });

  assert.equal(replacedUrls.length, 1);
  assert.ok(replacedUrls[0].includes("__sg=100000"));
  assert.equal(detected[0].willReload, true);
  assert.equal(detected[0].budgetExhausted, false);
  assert.equal(guard1.getReloadCount(), 1);
  guard1.destroy();

  clock = 110_000;
  const guard2 = initSkewGuard({
    window: win,
    document: doc,
    storage,
    maxReloadsPerWindow: 1,
    windowMs: 60_000,
    now: () => clock,
    onSkewDetected: (e) => detected.push(e),
    onReloadBlocked: (e) => blocked.push(e)
  });

  assert.equal(win.location.href, "https://app.example.com/dashboard");

  win.dispatchEvent({
    type: "unhandledrejection",
    reason: new Error("Failed to fetch dynamically imported module: https://app.example.com/assets/b.js"),
    preventDefault() {}
  });

  assert.equal(replacedUrls.length, 1);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].budgetExhausted, true);
  assert.equal(blocked[0].willReload, false);
  guard2.destroy();

  clock = 165_000;
  const guard3 = initSkewGuard({
    window: win,
    document: doc,
    storage,
    maxReloadsPerWindow: 1,
    windowMs: 60_000,
    now: () => clock
  });
  assert.equal(guard3.getReloadCount(), 0);
  const triggered = guard3.triggerRecovery({ kind: "webpack", message: "ChunkLoadError" });
  assert.equal(triggered, true);
  assert.equal(replacedUrls.length, 2);
  guard3.destroy();
});

test("handles vite:preloadError and same-origin script/link asset errors while ignoring cross-origin or img", () => {
  const { win, doc, storage, replacedUrls } = createMockEnv("https://app.example.com/");
  const events = [];

  const guard = initSkewGuard({
    window: win,
    document: doc,
    storage,
    maxReloadsPerWindow: 5,
    onSkewDetected: (e) => events.push(e)
  });

  win.dispatchEvent({
    type: "error",
    target: new MockElement("img", { src: "https://app.example.com/logo.png" })
  });
  win.dispatchEvent({
    type: "error",
    target: new MockElement("script", { src: "https://analytics.thirdparty.com/tracker.js" })
  });
  assert.equal(events.length, 0);

  let prevented = false;
  win.dispatchEvent({
    type: "vite:preloadError",
    detail: new Error("Unable to preload CSS for /assets/style-123.css"),
    preventDefault() {
      prevented = true;
    }
  });
  assert.equal(prevented, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "vite");
  assert.equal(events[0].source, "vite:preloadError");
  assert.equal(replacedUrls.length, 1);
  guard.destroy();

  const env2 = createMockEnv("https://app.example.com/");
  const events2 = [];
  const guard2 = initSkewGuard({
    window: env2.win,
    document: env2.doc,
    storage: env2.storage,
    onSkewDetected: (e) => events2.push(e)
  });
  env2.win.dispatchEvent({
    type: "error",
    target: new MockElement("script", { src: "https://app.example.com/_next/static/chunks/page-abc.js" }),
    preventDefault() {}
  });
  assert.equal(events2.length, 1);
  assert.equal(events2[0].kind, "asset-load");
  assert.equal(events2[0].url, "https://app.example.com/_next/static/chunks/page-abc.js");
  guard2.destroy();
});

test("preserves dirty form state across reload and excludes passwords, credit cards, and ignored inputs", () => {
  const env1 = createMockEnv("https://app.example.com/compose");
  const titleInput = new MockElement("input", { id: "post-title", type: "text", value: "Launching skewguard" });
  const bodyArea = new MockElement("textarea", { attrs: { name: "body" }, value: "Draft content here" });
  const agreeBox = new MockElement("input", { id: "agree", type: "checkbox", checked: true, defaultChecked: false });
  const passwordInput = new MockElement("input", { id: "pw", type: "password", value: "super-secret" });
  const ccInput = new MockElement("input", {
    id: "card",
    type: "text",
    attrs: { autocomplete: "cc-number" },
    value: "4111111111111111"
  });
  const ignoredInput = new MockElement("input", {
    id: "otp",
    type: "text",
    attrs: { "data-skewguard-ignore": "" },
    value: "998877"
  });
  env1.fields.push(titleInput, bodyArea, agreeBox, passwordInput, ccInput, ignoredInput);

  let clock = 500_000;
  const detected = [];
  const guard1 = initSkewGuard({
    window: env1.win,
    document: env1.doc,
    storage: env1.storage,
    preserveFormState: true,
    now: () => clock,
    onSkewDetected: (e) => detected.push(e)
  });

  guard1.triggerRecovery({ kind: "turbopack", message: "Failed to load chunk" });
  assert.equal(detected[0].preservedFields, 3);
  guard1.destroy();

  const env2 = createMockEnv(env1.replacedUrls[0]);
  const freshTitle = new MockElement("input", { id: "post-title", type: "text", value: "" });
  const freshBody = new MockElement("textarea", { attrs: { name: "body" }, value: "" });
  const freshAgree = new MockElement("input", { id: "agree", type: "checkbox", checked: false });
  const freshPw = new MockElement("input", { id: "pw", type: "password", value: "" });
  const freshCc = new MockElement("input", { id: "card", type: "text", attrs: { autocomplete: "cc-number" }, value: "" });
  const freshIgnored = new MockElement("input", { id: "otp", type: "text", attrs: { "data-skewguard-ignore": "" }, value: "" });
  env2.fields.push(freshTitle, freshBody, freshAgree, freshPw, freshCc, freshIgnored);

  let restoredCount = 0;
  clock = 502_000;
  const guard2 = initSkewGuard({
    window: env2.win,
    document: env2.doc,
    storage: env1.storage,
    preserveFormState: true,
    now: () => clock,
    onFormRestored: (count) => {
      restoredCount = count;
    }
  });

  assert.equal(restoredCount, 3);
  assert.equal(freshTitle.value, "Launching skewguard");
  assert.equal(freshBody.value, "Draft content here");
  assert.equal(freshAgree.checked, true);
  assert.equal(freshPw.value, "");
  assert.equal(freshCc.value, "");
  assert.equal(freshIgnored.value, "");
  assert.deepEqual(freshTitle.eventsFired, ["input", "change"]);
  assert.equal(env2.win.location.href, "https://app.example.com/compose");
  guard2.destroy();
});

test("prompt mode supports custom onPrompt and default accessible banner", () => {
  const { win, doc, storage, replacedUrls } = createMockEnv("https://app.example.com/editor");
  let promptCtx = null;

  const guard = initSkewGuard({
    window: win,
    document: doc,
    storage,
    mode: "prompt",
    onPrompt: (ctx) => {
      promptCtx = ctx;
    }
  });

  win.dispatchEvent({
    type: "unhandledrejection",
    reason: new Error("Failed to find Server Action"),
    preventDefault() {}
  });

  assert.ok(promptCtx);
  assert.equal(promptCtx.event.kind, "server-action");
  assert.equal(replacedUrls.length, 0);
  const ok = promptCtx.reload();
  assert.equal(ok, true);
  assert.equal(replacedUrls.length, 1);
  guard.destroy();

  const env2 = createMockEnv("https://app.example.com/editor");
  const guard2 = initSkewGuard({
    window: env2.win,
    document: env2.doc,
    storage: env2.storage,
    mode: "prompt"
  });
  env2.win.dispatchEvent({
    type: "unhandledrejection",
    reason: new Error("Importing a module script failed."),
    preventDefault() {}
  });
  const banner = env2.doc.getElementById("__skewguard_prompt__");
  assert.ok(banner);
  assert.equal(banner.getAttribute("role"), "status");
  guard2.destroy();
  assert.equal(env2.doc.getElementById("__skewguard_prompt__"), null);
});

test("passive fetch buildIdHeader watcher marks stale on mismatch and intercepts same-origin link clicks", async () => {
  const { win, doc, storage, replacedUrls } = createMockEnv("https://app.example.com/home");
  let currentBuild = "deploy-v1";
  const originalFetch = async () =>
    new Response("{}", {
      headers: { "x-deployment-id": currentBuild }
    });
  win.fetch = originalFetch;

  const events = [];
  const guard = initSkewGuard({
    window: win,
    document: doc,
    storage,
    buildIdHeader: "x-deployment-id",
    onSkewDetected: (e) => events.push(e)
  });

  await win.fetch("/api/me");
  assert.equal(guard.isStale(), false);
  assert.equal(events.length, 0);

  currentBuild = "deploy-v2";
  await win.fetch("/api/me");
  assert.equal(guard.isStale(), true);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "build-id");
  assert.equal(events[0].source, "fetch-header");

  const link = new MockElement("a", { attrs: { href: "/settings" } });
  let defaultPrevented = false;
  doc.dispatchEvent({
    type: "click",
    button: 0,
    target: link,
    defaultPrevented: false,
    preventDefault() {
      defaultPrevented = true;
      this.defaultPrevented = true;
    }
  });

  assert.equal(defaultPrevented, true);
  assert.equal(replacedUrls.length, 1);
  assert.ok(replacedUrls[0].startsWith("https://app.example.com/settings?__sg="));

  guard.destroy();
  assert.equal(win.fetch, originalFetch);
  assert.equal(doc.listenerCount("click"), 0);
});

test("SSR safety, restricted storage fallback, and singleton re-init teardown", () => {
  const ssrGuard = initSkewGuard({ window: undefined, document: undefined });
  assert.equal(ssrGuard.isStale(), false);
  assert.equal(ssrGuard.triggerRecovery(), false);
  assert.equal(ssrGuard.restoreFormState(), 0);
  assert.equal(ssrGuard.getReloadCount(), 0);
  ssrGuard.resetBudget();
  ssrGuard.destroy();

  const { win, doc } = createMockEnv("https://app.example.com/");
  const brokenStorage = createMockStorage(true);
  const g1 = initSkewGuard({ window: win, document: doc, storage: brokenStorage });
  assert.equal(win.listenerCount("error"), 1);
  const g2 = initSkewGuard({ window: win, document: doc, storage: brokenStorage });
  assert.equal(win.listenerCount("error"), 1);
  assert.equal(g2.triggerRecovery({ kind: "webpack", message: "ChunkLoadError" }), true);
  g2.destroy();
  assert.equal(win.listenerCount("error"), 0);
  g1.destroy();
});

test("CJS bundle loads cleanly via require()", () => {
  const cjs = require("../dist/index.cjs");
  assert.equal(typeof cjs.initSkewGuard, "function");
  assert.equal(typeof cjs.detectSkew, "function");
  assert.equal(cjs.detectSkew({ message: "Failed to find Server Action" })?.kind, "server-action");
});
