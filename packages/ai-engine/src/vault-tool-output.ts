import type { Entity } from "schema";

export const EXCERPT_MAX_CHARS = 240;
export const MAX_ENTITY_ALIASES = 16;
export const MAX_TOOL_TITLE_CHARS = 240;
export const MAX_TOOL_TYPE_CHARS = 80;
export const MAX_TOOL_ALIAS_CHARS = 120;

export function pushUniqueText(
  target: string[],
  value: string | undefined,
): void {
  const trimmed = value?.trim();
  if (!trimmed || target.includes(trimmed)) return;
  target.push(trimmed);
}

export function truncateBounded(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

export function buildExcerptInfo(
  entity: Entity,
  omitLore: boolean,
): { excerpt: string; fromLore: boolean } {
  const visibleContent = entity.content?.trim();
  const loreFallback = !omitLore ? entity.lore?.trim() : "";
  const source = visibleContent || loreFallback || "";
  const fromLore = !visibleContent && Boolean(loreFallback);
  const excerpt =
    source.length <= EXCERPT_MAX_CHARS
      ? source
      : `${source.slice(0, EXCERPT_MAX_CHARS - 1).trimEnd()}…`;
  return { excerpt, fromLore };
}
