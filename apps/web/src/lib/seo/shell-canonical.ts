/**
 * The static SPA shell ships a fallback canonical for `/` (see
 * `scripts/inject-shell-og.mjs`, #4303). The shell is also the document for
 * every other client-rendered route, and some of those set their own canonical
 * once they hydrate. Two canonical links is ambiguous, so the page's own tag
 * wins and the shell's fallback is dropped.
 */
export const SHELL_CANONICAL_ATTR = "data-shell-canonical";
export const SHELL_META_ATTR = "data-shell-meta";

function removeShellElementsWhenOverridden(
  doc: Document,
  selector: string,
  attr: string,
): void {
  const elements = doc.head.querySelectorAll(selector);
  if (elements.length < 2) return;
  for (const el of elements) {
    if (el.hasAttribute(attr)) el.remove();
  }
}

export function removeShellCanonicalWhenOverridden(doc: Document): void {
  removeShellElementsWhenOverridden(
    doc,
    'link[rel="canonical"]',
    SHELL_CANONICAL_ATTR,
  );
  removeShellElementsWhenOverridden(doc, "title", SHELL_META_ATTR);
  removeShellElementsWhenOverridden(
    doc,
    'meta[name="description"]',
    SHELL_META_ATTR,
  );
  removeShellElementsWhenOverridden(
    doc,
    'meta[name="robots"]',
    SHELL_META_ATTR,
  );
}

/** Watches the head for late-added canonicals; returns a stop function. */
export function watchShellCanonical(doc: Document): () => void {
  removeShellCanonicalWhenOverridden(doc);
  const observer = new MutationObserver(() =>
    removeShellCanonicalWhenOverridden(doc),
  );
  observer.observe(doc.head, { childList: true });
  return () => observer.disconnect();
}
