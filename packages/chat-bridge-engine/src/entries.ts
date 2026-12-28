import { normalizeEntityLabels } from "schema";
import type { SharedConnection, SharedNote } from "./types";

/** The part of a vault entry that a chat client can ask about. */
export interface VaultEntry {
  id: string;
  title: string;
  type: string;
  aliases?: string[];
  labels?: string[];
  parent?: string | null;
  visibility?: string;
  connections?: {
    target: string;
    type: string;
    label?: string;
    hidden?: boolean;
  }[];
}

/** The entry as the client may see it, with its text given separately. */
export const toSharedNote = (
  { id, title, type, aliases, labels }: VaultEntry,
  text: { content?: string; lore?: string },
  hidden: boolean,
): SharedNote => ({
  id,
  title,
  type,
  aliases: aliases ?? [],
  labels: normalizeEntityLabels(labels),
  content: text.content ?? "",
  lore: text.lore ?? "",
  hidden,
});

/** Links stored on the entry, links other entries hold to it, and nesting. */
export function connectionsOf<Entry extends VaultEntry>(
  id: string,
  find: (id: string) => Entry | undefined,
  all: Iterable<Entry>,
  isSecret: (entry: Entry) => boolean,
): SharedConnection[] {
  const links: SharedConnection[] = [];
  const add = (
    otherId: string,
    direction: SharedConnection["direction"],
    link: { type: string; label?: string; hidden?: boolean },
  ) => {
    const other = find(otherId);
    // A deleted entry can leave a link behind.
    if (!other) return;
    links.push({
      id: other.id,
      title: other.title,
      type: other.type,
      direction,
      relation: link.type,
      label: link.label,
      hidden: !!link.hidden || isSecret(other),
    });
  };
  const entry = find(id);
  if (!entry) return links;
  if (entry.parent) add(entry.parent, "to", { type: "is inside" });
  for (const link of entry.connections ?? []) add(link.target, "to", link);
  for (const other of all) {
    if (other.id === id) continue;
    if (other.parent === id) add(other.id, "from", { type: "is inside" });
    for (const link of other.connections ?? [])
      if (link.target === id) add(other.id, "from", link);
  }
  return links;
}
