import { afterEach, describe, expect, it } from "vitest";
import {
  SHELL_CANONICAL_ATTR,
  SHELL_META_ATTR,
  removeShellCanonicalWhenOverridden,
  watchShellCanonical,
} from "./shell-canonical";

const canonical = (href: string, shell = false) => {
  const link = document.createElement("link");
  link.rel = "canonical";
  link.href = href;
  if (shell) link.setAttribute(SHELL_CANONICAL_ATTR, "");
  return link;
};

const metaDescription = (content: string, shell = false) => {
  const meta = document.createElement("meta");
  meta.name = "description";
  meta.content = content;
  if (shell) meta.setAttribute(SHELL_META_ATTR, "");
  return meta;
};

const titleEl = (text: string, shell = false) => {
  const title = document.createElement("title");
  title.textContent = text;
  if (shell) title.setAttribute(SHELL_META_ATTR, "");
  return title;
};

const metaRobots = (content: string, shell = false) => {
  const meta = document.createElement("meta");
  meta.name = "robots";
  meta.content = content;
  if (shell) meta.setAttribute(SHELL_META_ATTR, "");
  return meta;
};

const hrefs = () =>
  [...document.head.querySelectorAll('link[rel="canonical"]')].map((l) =>
    l.getAttribute("href"),
  );

afterEach(() => {
  document.head.innerHTML = "";
});

describe("removeShellCanonicalWhenOverridden", () => {
  it("drops the shell canonical when a page sets a different one", () => {
    document.head.append(
      canonical("https://codexcryptica.com/", true),
      canonical("https://codexcryptica.com/share/abc"),
    );
    removeShellCanonicalWhenOverridden(document);
    expect(hrefs()).toEqual(["https://codexcryptica.com/share/abc"]);
  });

  it("keeps the shell canonical when it is the only one", () => {
    document.head.append(canonical("https://codexcryptica.com/", true));
    removeShellCanonicalWhenOverridden(document);
    expect(hrefs()).toEqual(["https://codexcryptica.com/"]);
  });

  it("never removes a page's own canonical", () => {
    document.head.append(
      canonical("https://codexcryptica.com/a"),
      canonical("https://codexcryptica.com/b"),
    );
    removeShellCanonicalWhenOverridden(document);
    expect(hrefs()).toHaveLength(2);
  });

  it("drops [data-shell-meta] title and meta description only when overridden and preserves non-shell tags", () => {
    document.head.append(
      titleEl("Share Title | Codex Cryptica", true),
      metaDescription("Share desc", true),
    );
    removeShellCanonicalWhenOverridden(document);
    expect(document.head.querySelectorAll("title")).toHaveLength(1);
    expect(
      document.head.querySelectorAll('meta[name="description"]'),
    ).toHaveLength(1);

    document.head.append(
      titleEl("Vault Workspace"),
      metaDescription("Vault desc"),
    );
    removeShellCanonicalWhenOverridden(document);
    expect(
      [...document.head.querySelectorAll("title")].map((el) => el.textContent),
    ).toEqual(["Vault Workspace"]);
    expect(
      [...document.head.querySelectorAll('meta[name="description"]')].map(
        (el) => el.getAttribute("content"),
      ),
    ).toEqual(["Vault desc"]);

    document.head.append(
      titleEl("Extra Non-Shell Title"),
      metaDescription("Extra Non-Shell desc"),
    );
    removeShellCanonicalWhenOverridden(document);
    expect(document.head.querySelectorAll("title")).toHaveLength(2);
    expect(
      document.head.querySelectorAll('meta[name="description"]'),
    ).toHaveLength(2);
  });

  it("drops [data-shell-meta] meta robots only when overridden and preserves non-shell robots tags", () => {
    document.head.append(metaRobots("index, follow", true));
    removeShellCanonicalWhenOverridden(document);
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(
      1,
    );

    document.head.append(metaRobots("noindex, follow"));
    removeShellCanonicalWhenOverridden(document);
    expect(
      [...document.head.querySelectorAll('meta[name="robots"]')].map((el) =>
        el.getAttribute("content"),
      ),
    ).toEqual(["noindex, follow"]);

    document.head.append(metaRobots("noarchive"));
    removeShellCanonicalWhenOverridden(document);
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(
      2,
    );
  });
});

describe("watchShellCanonical", () => {
  it("removes the shell canonical when a page adds its own later", async () => {
    document.head.append(canonical("https://codexcryptica.com/", true));
    const stop = watchShellCanonical(document);
    document.head.append(canonical("https://codexcryptica.com/share/abc"));
    await Promise.resolve();
    expect(hrefs()).toEqual(["https://codexcryptica.com/share/abc"]);
    stop();
  });

  it("removes [data-shell-meta] title and description when SvelteKit appends page tags later", async () => {
    document.head.append(
      titleEl("Share Title | Codex Cryptica", true),
      metaDescription("Share desc", true),
    );
    const stop = watchShellCanonical(document);
    document.head.append(
      titleEl("Home | Codex Cryptica"),
      metaDescription("Home desc"),
    );
    await Promise.resolve();
    expect(
      [...document.head.querySelectorAll("title")].map((el) => el.textContent),
    ).toEqual(["Home | Codex Cryptica"]);
    expect(
      [...document.head.querySelectorAll('meta[name="description"]')].map(
        (el) => el.getAttribute("content"),
      ),
    ).toEqual(["Home desc"]);
    stop();
  });

  it("stops watching after the returned stop function is called", async () => {
    document.head.append(canonical("https://codexcryptica.com/", true));
    const stop = watchShellCanonical(document);
    stop();
    document.head.append(canonical("https://codexcryptica.com/x"));
    await Promise.resolve();
    expect(hrefs()).toHaveLength(2);
  });
});
