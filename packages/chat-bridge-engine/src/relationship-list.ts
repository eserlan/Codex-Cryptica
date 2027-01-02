import { parseJsonObject } from "./edits";
import { describeConnections } from "./entity-revision";
import type { SharedConnection } from "./types";

const MAX_KEY_CHARS = 300;
const MAX_OFFSET = 999_999;

export interface ListRelationshipsArgs {
  id: string;
  /** Only the links to or from this entry. */
  otherId?: string;
  offset: number;
}

const isKey = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= MAX_KEY_CHARS;

const isOffset = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= MAX_OFFSET;

export function parseListRelationships(
  value: string,
): ListRelationshipsArgs | null {
  const args = parseJsonObject(value);
  if (!args) return null;
  const { id, otherId, offset = 0, ...rest } = args;
  if (Object.keys(rest).length > 0 || !isKey(id) || !isOffset(offset))
    return null;
  if (otherId === undefined) return { id, offset };
  return isKey(otherId) ? { id, otherId, offset } : null;
}

/**
 * One page of the links of an entry, with the tokens that an edit has to name.
 * Nesting has no tokens, as `move_entity` changes that.
 */
export async function describeRelationships(
  { id, otherId, offset }: ListRelationshipsArgs,
  connections: SharedConnection[],
  vaultId?: string,
): Promise<string> {
  const links = connections.filter(
    (link) => link.edge && (otherId === undefined || link.id === otherId),
  );
  const page = await describeConnections(links.slice(offset));
  const nextOffset = offset + page.connections.length;
  return JSON.stringify({
    ...(vaultId ? { vaultId } : {}),
    id,
    total: links.length,
    relationships: page.connections,
    ...(nextOffset < links.length ? { nextOffset } : {}),
  });
}
