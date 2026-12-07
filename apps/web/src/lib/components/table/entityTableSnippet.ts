import type { Entity } from "schema";
import { stripPlainSnippet } from "@codex/vault-engine";

const DEFAULT_MAX_LENGTH = 140;

/**
 * Build a short, plain-text summary snippet for a table row from an entity's
 * body. Prefers `content`, falling back to `lore`. Markdown is stripped so the
 * snippet reads cleanly in a single cell. Returns "" when there is no body —
 * the table renders that as an em dash so gaps stay visible.
 */
export function entitySnippet(
  entity: Pick<Entity, "content" | "lore">,
  maxLength: number = DEFAULT_MAX_LENGTH,
): string {
  const raw = entity.content?.trim() || entity.lore?.trim() || "";
  if (!raw) return "";

  const plain = stripPlainSnippet(raw);
  if (!plain) return "";
  if (plain.length <= maxLength) return plain;

  return `${plain.slice(0, maxLength).trimEnd()}…`;
}
