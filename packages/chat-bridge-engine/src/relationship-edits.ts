import {
  parseRelationshipCommand,
  type RelationshipCommand,
  type UpdateRelationship,
} from "schema";
import {
  edgeRefsOf,
  edgeTokensOf,
  type EdgeLink,
  type EdgeTokens,
} from "./edges";
import type { Receipts } from "./edits";
import { isExactLink, isSameLink } from "./links";
import { QueuedWrites } from "./queued-writes";

export type RelationshipRefusalReason =
  | "missing_entity"
  | "missing_relationship"
  | "stale_revision"
  | "duplicate_relationship"
  | "gm_only";

export type RelationshipRefusal = {
  status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown";
  reason?: RelationshipRefusalReason;
};

/** `id` is the entry that holds the link. */
export type SavedRelationship = {
  status: "saved";
  id: string;
  targetId: string;
} & (
  | ({ relation: string; label?: string; hidden: boolean } & EdgeTokens)
  | { edgeId: string; deleted: true }
);

export type CommitRelationship = (
  command: RelationshipCommand,
  current: () => boolean,
) => Promise<SavedRelationship | RelationshipRefusal>;

export type RelationshipPlan<Link extends EdgeLink> =
  | {
      ok: true;
      /** False when the link is already as asked, so nothing needs saving. */
      changed: boolean;
      /** The one link that was named, as it was. */
      link: Link;
      /** Every link the source entry holds afterwards. */
      links: Link[];
      saved: SavedRelationship;
    }
  | { ok: false; refusal: RelationshipRefusal };

const refuse = (
  status: RelationshipRefusal["status"],
  reason: RelationshipRefusalReason,
) => ({ ok: false as const, refusal: { status, reason } });

function changeLink<Link extends EdgeLink>(
  link: Link,
  { relation, label, hidden }: UpdateRelationship,
): Link {
  const next = { ...link };
  if (relation !== undefined) next.type = relation;
  if (label === null) delete next.label;
  else if (label !== undefined) next.label = label;
  // A visible link has no flag, so that the saved entry stays as it was.
  // A GM-only link is kept from players already. Hiding it would also take it
  // off the GM's own graph, and chat could not put it back.
  if (hidden === true && !link.gmOnly) next.hidden = true;
  else if (hidden === false) delete next.hidden;
  return next;
}

async function planUpdate<Link extends EdgeLink>(
  command: UpdateRelationship,
  links: readonly Link[],
  at: number,
  tokens: EdgeTokens,
): Promise<RelationshipPlan<Link>> {
  const link = links[at];
  // Only the user can show players a link that was marked GM-only.
  if (command.hidden === false && link.gmOnly)
    return refuse("invalid", "gm_only");
  const next = changeLink(link, command);
  const isRenamed = !isExactLink(next, link);
  const changed =
    isRenamed || (next.hidden === true) !== (link.hidden === true);
  // Copies that are there already can still be hidden, or differ in case.
  const isCopy = isSameLink(next, link) ? isExactLink : isSameLink;
  if (isRenamed && links.some((other, i) => i !== at && isCopy(other, next)))
    return refuse("conflict", "duplicate_relationship");
  const after = links.map((other, i) => (i === at ? next : other));
  const { sourceId, targetId } = command;
  const ref = edgeRefsOf(sourceId, after, targetId).find(
    (candidate) => candidate.at === at,
  )!;
  return {
    ok: true,
    changed,
    link,
    links: after,
    saved: {
      status: "saved",
      id: sourceId,
      targetId,
      ...(changed ? await edgeTokensOf(ref.edge) : tokens),
      relation: next.type,
      ...(next.label ? { label: next.label } : {}),
      hidden: ref.edge.hidden || ref.edge.gmOnly,
    },
  };
}

/** Finds the one link a command names, and works out the links afterwards. */
export async function planRelationshipEdit<Link extends EdgeLink>(
  command: RelationshipCommand,
  links: readonly Link[] = [],
): Promise<RelationshipPlan<Link>> {
  const { sourceId, targetId, edgeId, revision } = command;
  const candidates = await Promise.all(
    edgeRefsOf(sourceId, links, targetId).map(async ({ at, edge }) => ({
      at,
      tokens: await edgeTokensOf(edge),
    })),
  );
  const found = candidates.find(({ tokens }) => tokens.edgeId === edgeId);
  if (!found) return refuse("conflict", "missing_relationship");
  const { at, tokens } = found;
  if (tokens.revision !== revision) return refuse("conflict", "stale_revision");
  if (command.name === "update_relationship")
    return planUpdate(command, links, at, tokens);
  return {
    ok: true,
    changed: true,
    link: links[at],
    links: links.filter((_, i) => i !== at),
    saved: { status: "saved", id: sourceId, targetId, edgeId, deleted: true },
  };
}

/** One queue per share. */
export class RelationshipEdits extends QueuedWrites<RelationshipCommand> {
  constructor(commit: CommitRelationship, receipts?: Receipts) {
    super(parseRelationshipCommand, commit, receipts);
  }
}
