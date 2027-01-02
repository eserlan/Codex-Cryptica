import {
  isPrivateConnection,
  normalizeEntityAliases,
  normalizeEntityLabels,
  type EntityImageAttachment,
  type ImageFocus,
  type LegacyArtDirectionInput,
} from "schema";
import { edgeRefsOf, type EdgeLink, type EdgeRef } from "./edges";
import { normalizeParentId } from "./edits";
import {
  summarizeEntityImages,
  type EntityImageDiscoverySource,
} from "./image-discovery";
import type { SharedConnection, SharedNote } from "./types";

/** The part of a vault entry that a chat client can ask about. */
export interface VaultEntry {
  id: string;
  title: string;
  type: string;
  status?: string;
  aliases?: string[];
  labels?: string[];
  tags?: string[];
  summary?: string;
  contentPreview?: string;
  parent?: string | null;
  filePath?: string;
  _path?: string | string[];
  visibility?: string;
  image?: string;
  thumbnail?: string;
  imageFocus?: ImageFocus;
  imageArtDirection?: LegacyArtDirectionInput;
  images?: readonly EntityImageAttachment[];
  createdAt?: number;
  updatedAt?: number;
  connections?: EdgeLink[];
}

/** The entry as the client may see it, with its text given separately. */
export const toSharedNote = (
  entry: VaultEntry,
  text: { content?: string; lore?: string },
  hidden: boolean,
): SharedNote => {
  const { id, title, type, aliases, labels } = entry;
  const { hasImage, imageCount, hiddenImageCount } =
    summarizeEntityImages(entry);
  return {
    id,
    title,
    type,
    aliases: normalizeEntityAliases(aliases),
    labels: normalizeEntityLabels(labels),
    parentId: normalizeParentId(entry.parent),
    content: text.content ?? "",
    lore: text.lore ?? "",
    hidden,
    hasImage,
    imageCount,
    ...(hiddenImageCount > 0 ? { hiddenImageCount } : {}),
  };
};

/** Projects a vault entry into a read-only image discovery source. */
export const toEntityImageDiscoverySource = (
  entry: VaultEntry,
  hidden: boolean,
): EntityImageDiscoverySource => ({
  id: entry.id,
  type: entry.type,
  image: entry.image,
  thumbnail: entry.thumbnail,
  imageFocus: entry.imageFocus,
  imageArtDirection: entry.imageArtDirection,
  images: entry.images,
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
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
    link: Omit<EdgeLink, "target">,
    edge?: EdgeRef,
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
      hidden: isPrivateConnection(link) || isSecret(other),
      ...(edge ? { edge } : {}),
    });
  };
  const entry = find(id);
  if (!entry) return links;
  if (entry.parent) add(entry.parent, "to", { type: "is inside" });
  for (const { link, edge } of edgeRefsOf(id, entry.connections))
    add(link.target, "to", link, edge);
  for (const other of all) {
    if (other.id === id) continue;
    if (other.parent === id) add(other.id, "from", { type: "is inside" });
    for (const { link, edge } of edgeRefsOf(other.id, other.connections, id))
      add(other.id, "from", link, edge);
  }
  return links;
}

/** Preserves presence of optional metadata without adding undefined fields. */
export function optionalEntryFields(
  entry: VaultEntry,
): Pick<VaultEntry, "status" | "tags" | "summary" | "contentPreview"> {
  return {
    ...(entry.status !== undefined ? { status: entry.status } : {}),
    ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
    ...(entry.summary !== undefined ? { summary: entry.summary } : {}),
    ...(entry.contentPreview !== undefined
      ? { contentPreview: entry.contentPreview }
      : {}),
  };
}
