export function mountDefaultPrompt(doc: Document, onReload: () => void, onDismiss: () => void): () => void {
  const id = "__skewguard_prompt__";
  doc.getElementById(id)?.parentNode?.removeChild(doc.getElementById(id)!);

  const box = doc.createElement("div");
  box.id = id;
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  box.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;background:#111827;color:#fff;font:500 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)";

  const label = doc.createElement("span");
  label.textContent = "Update available.";

  const mkBtn = (text: string, css: string, fn: () => void) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.style.cssText = `border:0;border-radius:6px;padding:6px 10px;font:600 12px system-ui,sans-serif;cursor:pointer;${css}`;
    b.addEventListener("click", fn);
    return b;
  };

  box.appendChild(label);
  box.appendChild(mkBtn("Reload", "background:#3b82f6;color:#fff", onReload));
  box.appendChild(mkBtn("Dismiss", "background:transparent;color:#d1d5db;border:1px solid #4b5563", onDismiss));
  (doc.body || doc.documentElement)?.appendChild(box);

  return () => {
    box.parentNode?.removeChild(box);
  };
}
