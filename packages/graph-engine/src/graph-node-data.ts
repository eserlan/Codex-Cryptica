import {
  isPlaceholderImageUrl,
  type Entity,
  type TemporalMetadata,
} from "schema";
import type { GraphNode } from "./graph-elements";

type NodeData = GraphNode["data"] & {
  entity: Pick<
    Entity,
    "id" | "title" | "type" | "labels" | "silhouette" | "illustrationId"
  >;
  silhouette?: string;
  isRevealed?: boolean;
};

const EMPTY_LABELS: string[] = [];

const formatDate = (date?: TemporalMetadata) => {
  if (!date || date.year === undefined) return "";
  if (date.label) return date.label;

  // Manual string construction avoids padding allocations in this hot loop.
  const { year, day } = date;
  const month = "month" in date ? date.month : undefined;
  let str = "" + year;
  if (month !== undefined) {
    str += month < 10 ? "-0" + month : "-" + month;
    if (day !== undefined) {
      str += day < 10 ? "-0" + day : "-" + day;
    }
  }
  return str;
};

// Stable per-id variants avoid data patches and full style passes on rebuild.
const getTextureVariant = (id: string) => {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
};

const hasLabel = (
  labels: string[] | undefined,
  first: string,
  second?: string,
) => {
  if (!labels) return false;
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].toLowerCase();
    if (label === first || label === second) return true;
  }
  return false;
};

const addNodeImages = (data: NodeData, entity: Entity) => {
  // Stock placeholder art is left off so the node gets its silhouette.
  if (entity.image && !isPlaceholderImageUrl(entity.image))
    data.image = entity.image;
  if (entity.thumbnail && !isPlaceholderImageUrl(entity.thumbnail))
    data.thumbnail = entity.thumbnail;
  if (entity.imageFocus) data.imageFocus = entity.imageFocus;
  if (entity.silhouette) data.silhouette = entity.silhouette;
};

export const createGraphNodeData = (
  entity: Entity,
  weight: number,
): NodeData => {
  const data: NodeData = {
    id: entity.id,
    label: entity.title || entity.id || "Untitled",
    type: entity.type,
    status: entity.status,
    weight,
    date: entity.date,
    start_date: entity.start_date,
    end_date: entity.end_date,
    dateLabel: formatDate(entity.date || entity.start_date || entity.end_date),
    labels: entity.labels ?? EMPTY_LABELS,
    textureVariant: getTextureVariant(entity.id),
    entity: {
      id: entity.id,
      title: entity.title,
      type: entity.type,
      labels: entity.labels,
      silhouette: entity.silhouette,
      illustrationId: entity.illustrationId,
    },
  };

  if (hasLabel(entity.labels, "past")) data.isPast = true;
  if (hasLabel(entity.labels, "important")) data.isImportant = true;
  addNodeImages(data, entity);
  if (entity.guestChatConfig?.isEnabled) data.isChatEnabled = true;

  const legacyTags = (entity as { tags?: string[] }).tags;
  if (
    hasLabel(entity.labels, "revealed", "visible") ||
    hasLabel(legacyTags, "revealed", "visible")
  ) {
    data.isRevealed = true;
  }
  return data;
};
