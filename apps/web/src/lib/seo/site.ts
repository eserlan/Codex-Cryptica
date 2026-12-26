const DEFAULT_PUBLIC_APP_URL = "https://codexcryptica.com";
const DEFAULT_ROBOTS_DIRECTIVE = "index, follow";
const DEFAULT_ROBOTS_DIRECTIVE_RE = /^index\s*,\s*follow$/i;

const normalizeOrigin = (value: string) => value.trim().replace(/\/+$/, "");

export const getPublicAppUrl = () =>
  normalizeOrigin(
    import.meta.env.VITE_PUBLIC_APP_URL || DEFAULT_PUBLIC_APP_URL,
  );

export const buildAbsoluteUrl = (path: string, origin = getPublicAppUrl()) => {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return normalizedPath === "/" ? `${origin}/` : `${origin}${normalizedPath}`;
};

export const getRobotsDirective = () =>
  import.meta.env.VITE_ROBOTS_DIRECTIVE?.trim() || DEFAULT_ROBOTS_DIRECTIVE;

/**
 * Returns a non-default global robots override for root `+layout.svelte`,
 * ignoring unset, empty, or `"index, follow"` values so page-level SeoHead
 * tags remain the single `<meta name="robots">` source in production.
 */
export const getGlobalRobotsOverride = (
  raw: string | undefined = import.meta.env.VITE_ROBOTS_DIRECTIVE,
): string | undefined => {
  const trimmed = raw?.trim();
  if (!trimmed || DEFAULT_ROBOTS_DIRECTIVE_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
};
