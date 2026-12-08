export interface VisualEntityLike {
  id?: string;
  title: string;
  type?: string;
  categoryId?: string;
  labels?: string[];
  content?: string;
  lore?: string;
  artDirection?: string;
  imageArtDirection?: { statureId?: string };
  parent?: string;
  connections?: Array<{ target: string }>;
}

/** How far up a parent chain a look is inherited before giving up. */
const MAX_ART_DIRECTION_DEPTH = 4;

/** Entity types whose look is meant to be shared by what belongs to them. */
const LOOK_DEFINING_TYPES = new Set([
  "faction",
  "organization",
  "organisation",
  "culture",
  "world",
]);

export function extractArtDirectionFromText(text?: string) {
  if (!text) return undefined;
  const match = text.match(
    /(?:^|\n)#{1,4}\s*(?:art direction|default art style|visual direction)\s*\n+([\s\S]*?)(?=\n#{1,4}\s|\n---|\s*$)/i,
  );
  return match?.[1]?.trim();
}

function extractEntityArtDirection(entity: VisualEntityLike) {
  return (
    entity.artDirection ||
    extractArtDirectionFromText(entity.content) ||
    extractArtDirectionFromText(entity.lore)
  );
}

function resolveAncestorArtDirection(
  entity: VisualEntityLike,
  entities: Record<string, VisualEntityLike>,
  seen: Set<string>,
): string | undefined {
  let ancestor = entity.parent ? entities[entity.parent] : undefined;
  for (let depth = 0; ancestor && depth < MAX_ART_DIRECTION_DEPTH; depth++) {
    if (seen.has(ancestor.id || "")) break;
    seen.add(ancestor.id || "");
    const text = extractEntityArtDirection(ancestor);
    if (text) return text;
    ancestor = ancestor.parent ? entities[ancestor.parent] : undefined;
  }
  return undefined;
}

function resolveConnectedArtDirection(
  entity: VisualEntityLike,
  entities: Record<string, VisualEntityLike>,
  seen: Set<string>,
): string | undefined {
  for (const connection of entity.connections || []) {
    const linked = entities[connection.target];
    if (!linked || seen.has(linked.id || "")) continue;
    if (!LOOK_DEFINING_TYPES.has((linked.type || "").toLowerCase())) continue;
    const text = extractEntityArtDirection(linked);
    if (text) return text;
  }
  return undefined;
}

/**
 * Prefer the entity's own look, then its parent chain, then connected factions,
 * cultures and worlds. Arbitrary connections do not define a shared look.
 */
export function resolveArtDirection(
  entity: VisualEntityLike,
  entities: Record<string, VisualEntityLike> | undefined,
): { text?: string; inherited: boolean } {
  const own = extractEntityArtDirection(entity);
  if (own) return { text: own, inherited: false };
  if (!entities) return { inherited: false };

  const seen = new Set<string>([entity.id || ""]);
  const inherited =
    resolveAncestorArtDirection(entity, entities, seen) ||
    resolveConnectedArtDirection(entity, entities, seen);
  return inherited
    ? { text: inherited, inherited: true }
    : { inherited: false };
}
