import type { Entity } from "schema";
import type { VaultToolDependencies } from "./vault-tool-contract";
import { toToolId } from "./vault-tool-handles";

export const EXCERPT_MAX_CHARS = 240;
export const MAX_ENTITY_ALIASES = 16;
export const MAX_TOOL_TITLE_CHARS = 240;
export const MAX_TOOL_TYPE_CHARS = 80;
const MAX_TOOL_ALIAS_CHARS = 120;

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

export function boundEntityAliases(entity: Entity): string[] {
  return (entity.aliases ?? [])
    .slice(0, MAX_ENTITY_ALIASES)
    .map((alias) => truncateBounded(alias, MAX_TOOL_ALIAS_CHARS));
}

export function toToolEntitySummary(
  entity: Entity,
  deps: VaultToolDependencies,
): { id: string; title: string; type: string } {
  return {
    id: toToolId(entity.id, deps),
    title: truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS),
    type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
  };
}

export function buildExcerptInfo(
  entity: Entity,
  omitLore: boolean,
): { excerpt: string; fromLore: boolean } {
  const visibleContent = entity.content?.trim();
  const loreFallback = !omitLore ? entity.lore?.trim() : "";
  const source = visibleContent || loreFallback || "";
  const fromLore = !visibleContent && Boolean(loreFallback);
  const excerpt = truncateBounded(source, EXCERPT_MAX_CHARS);
  return { excerpt, fromLore };
}
