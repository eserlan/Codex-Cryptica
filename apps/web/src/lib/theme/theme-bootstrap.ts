export interface ThemeBootstrapOptions {
  includeWorkspace?: boolean;
  fallback?: boolean;
  allowStored?: boolean;
  publicMap?: Readonly<Record<string, string>>;
}

/**
 * Pre-paint theme bootstrap for prerendered public pages (#5149).
 *
 * The app.html inline script exposes `window.__codexApplyTheme`, which sets
 * the theme CSS variables before the body is parsed. A page whose genre is
 * known at render time emits this script in its head so the first paint is
 * already themed, instead of flashing the workspace theme until hydration
 * applies the genre via a post-mount effect.
 *
 * Returns "" for no theme, and for the workspace theme (the app.html default)
 * unless `includeWorkspace` or `fallback` is set. app.html first applies the
 * visitor's saved theme, so a page that explicitly declares `workspace` has to
 * ask for it.
 */
export function themeBootstrapScript(
  themeId: string | null | undefined,
  {
    includeWorkspace = false,
    fallback = false,
    allowStored = true,
    publicMap,
  }: ThemeBootstrapOptions = {},
): string {
  if (!themeId || (themeId === "workspace" && !includeWorkspace && !fallback)) {
    return "";
  }
  // Keep an arbitrary id or publicMap payload from closing the inline script element.
  const escapeScriptJson = (value: unknown) =>
    JSON.stringify(value).replaceAll("<", "\\u003C");
  const serializedTheme = escapeScriptJson(themeId);
  if (!fallback) {
    return (
      "<" +
      "script>window.__codexApplyTheme && window.__codexApplyTheme(" +
      serializedTheme +
      ");</" +
      "script>"
    );
  }

  const options: {
    fallback: true;
    stored?: false;
    publicMap?: Readonly<Record<string, string>>;
  } = { fallback: true };
  if (allowStored === false) {
    options.stored = false;
  }
  if (publicMap && Object.keys(publicMap).length > 0) {
    options.publicMap = publicMap;
  }

  return (
    "<" +
    "script>window.__codexApplyTheme && window.__codexApplyTheme(" +
    serializedTheme +
    "," +
    escapeScriptJson(options) +
    ");</" +
    "script>"
  );
}
