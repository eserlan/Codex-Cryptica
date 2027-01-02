import type { VaultNoteSummary } from "chat-bridge-engine";
import { hasEntityDescription } from "schema";
type SummaryEntry = Pick<
  VaultNoteSummary,
  | "image"
  | "parent"
  | "connections"
  | "summary"
  | "content"
  | "lore"
  | "hasDescription"
> & { textLoaded: boolean };
/** Preserve optional graph and image fields without materialising missing values. */
export function noteSummaryReferences(
  entry: Pick<SummaryEntry, "image" | "connections"> & {
    parent?: string | null;
  },
): Pick<VaultNoteSummary, "image" | "parent" | "connections"> {
  return {
    ...(entry.image !== undefined ? { image: entry.image } : {}),
    ...(typeof entry.parent === "string" ? { parent: entry.parent } : {}),
    ...(entry.connections !== undefined
      ? { connections: entry.connections }
      : {}),
  };
}
export function noteSummaryBodyFields(
  entry: Omit<SummaryEntry, "image" | "parent" | "connections">,
  includeBodies: boolean,
): Pick<VaultNoteSummary, "content" | "lore" | "hasDescription"> {
  if (includeBodies)
    return entry.textLoaded
      ? { content: entry.content ?? "", lore: entry.lore ?? "" }
      : {};
  const hasDescription =
    entry.hasDescription !== undefined
      ? entry.hasDescription
      : entry.textLoaded
        ? hasEntityDescription(entry)
        : undefined;
  return hasDescription !== undefined ? { hasDescription } : {};
}
