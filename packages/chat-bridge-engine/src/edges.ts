import { hashChangePayload } from "./change-receipts";

/** A link as an entry stores it. */
export interface EdgeLink {
  target: string;
  type: string;
  label?: string;
  hidden?: boolean;
  gmOnly?: boolean;
}

/** Tells one stored link from every other, including exact copies of it. */
export interface EdgeRef {
  sourceId: string;
  targetId: string;
  type: string;
  label: string;
  hidden: boolean;
  gmOnly: boolean;
  /** Which of the links with these ends, type and label it is. */
  ordinal: number;
  /** How many links have these ends, type and label. */
  copies: number;
}

export interface EdgeTokens {
  edgeId: string;
  revision: string;
}

const TOKEN_CHARS = 16;

/** As long as real tokens, to work out how long an answer will be. */
export const EDGE_TOKENS_PLACEHOLDER: EdgeTokens = {
  edgeId: "e_" + "0".repeat(TOKEN_CHARS),
  revision: "0".repeat(TOKEN_CHARS),
};

const identityOf = (link: EdgeLink) =>
  JSON.stringify([link.target, link.type, link.label ?? ""]);

/** The links an entry holds, to one other entry when `targetId` is given. */
export function edgeRefsOf<Link extends EdgeLink>(
  sourceId: string,
  links: readonly Link[] | null | undefined,
  targetId?: string,
): { link: Link; edge: EdgeRef; at: number }[] {
  const copies = new Map<string, number>();
  const refs: { link: Link; identity: string; ordinal: number; at: number }[] =
    [];
  // One damaged entry must not stop every other entry from being read.
  const held: readonly Link[] = Array.isArray(links) ? links : [];
  held.forEach((link, at) => {
    if (targetId !== undefined && link.target !== targetId) return;
    const identity = identityOf(link);
    const ordinal = copies.get(identity) ?? 0;
    copies.set(identity, ordinal + 1);
    refs.push({ link, identity, ordinal, at });
  });
  return refs.map(({ link, identity, ordinal, at }) => ({
    link,
    at,
    edge: {
      sourceId,
      targetId: link.target,
      type: link.type,
      label: link.label ?? "",
      hidden: link.hidden === true,
      gmOnly: link.gmOnly === true,
      ordinal,
      copies: copies.get(identity)!,
    },
  }));
}

// A JSON array keeps the fields apart, whatever a label contains.
const tokenOf = async (fields: unknown[]) =>
  (await hashChangePayload(JSON.stringify(fields))).slice(0, TOKEN_CHARS);

/**
 * Names a link and its present state. Nothing is stored in the vault, so a new
 * type or label gives the link a new ID. The number of copies is part of the
 * revision: when one is deleted, the next takes over its ID, and a repeated
 * delete must not remove that one too.
 */
export async function edgeTokensOf(edge: EdgeRef): Promise<EdgeTokens> {
  const { sourceId, targetId, type, label, ordinal } = edge;
  const identity = [sourceId, targetId, type, label, ordinal];
  const state = [edge.hidden, edge.gmOnly, edge.copies];
  const [id, revision] = await Promise.all([
    tokenOf(["cc-edge", ...identity]),
    tokenOf(["cc-edge-revision", ...identity, ...state]),
  ]);
  return { edgeId: "e_" + id, revision };
}
