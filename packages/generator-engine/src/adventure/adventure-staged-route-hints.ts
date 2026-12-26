import { sameName } from "../adventure-name";

/**
 * Stage 3 cannot edit the location links Stage 2 wrote, so the scenario
 * analyser's route findings ("add an alternate route") give it nothing it can
 * act on and its retry fails the same way. These rewrite each route finding
 * into the fix Stage 3 does own: a discovery is a route from where it is found
 * to the place its "opens" names, and the climax can move.
 */

const CRUCIBLE_SINGLE_ROUTE =
  /^Crucible location "(.+)" relies on a single independent route/;
const CHOKEPOINT =
  /^Location "(.+)" is a single-point-of-failure chokepoint to a Crucible location/;
const UNREACHABLE_LOCATION = /^"(.+)" \(location\) is unreachable/;

/** The Stage 3 version of one scenario-analyser finding. */
export function stage3RouteProblem(problem: string): string {
  const single = CRUCIBLE_SINGLE_ROUTE.exec(problem);
  if (single) {
    const site = single[1];
    return `The climax location "${site}" has only one independent way in. Add a discovery found at a different established location, with "opens": "${site}" exactly, or move the climax to a location that already has two separate ways in.`;
  }
  const choke = CHOKEPOINT.exec(problem);
  if (choke) {
    const via = choke[1];
    return `Every way to the climax location passes through "${via}". Add a discovery found at an established location other than "${via}" whose "opens" is the climax location's exact name, or move the climax.`;
  }
  const unreachable = UNREACHABLE_LOCATION.exec(problem);
  if (unreachable) {
    const site = unreachable[1];
    return `"${site}" has no way in from the opening situation. Add a discovery found at a location the party can reach, with "opens": "${site}" exactly.`;
  }
  return problem;
}

/**
 * Whether a discovery's "opens" is a decision rather than a place, person or
 * asset. The prompt allows either, so only a place-like "opens" should be
 * held to naming something established.
 */
export function opensIsDecision(opens: string): boolean {
  return /\b(decision|decide|decides|choice|choose|chooses)\b/i.test(opens);
}

const ROUTE_LABEL_SPLIT_RE = /\s+[↔→]\s+/;

/** The place a discovery opens: the far end of a locked-route label, else "opens" as written. */
export const opensPlace = (opens: string): string =>
  opens.split(ROUTE_LABEL_SPLIT_RE).at(-1)!.trim();

/**
 * Whether a discovery's "opens" is a locked-route label (`A ↔ B` or `A → B`)
 * whose endpoints are both established names.
 */
export function opensIsRoute(
  opens: string,
  established: readonly string[],
): boolean {
  const parts = opens.split(ROUTE_LABEL_SPLIT_RE).map((p) => p.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  return (
    established.some((n) => sameName(n, parts[0]!)) &&
    established.some((n) => sameName(n, parts[1]!))
  );
}

// The whole value, or followed by punctuation, so "the Unknown Hand" and
// "Nobody's Children" stay names.
const NO_HOLDER =
  /^(no ?one|none|nobody|unheld|unclaimed|unknown|n\/a|-+)\s*($|[;:,.(—–])/i;

/**
 * "heldBy" with no holder in it ("no one; trapped behind the breach") reads
 * as empty, so Stage 2 is not asked to create an NPC called "no one".
 */
export function holderName(heldBy: string): string {
  return NO_HOLDER.test(heldBy.trim()) ? "" : heldBy;
}

// The players' own group. "The Party of the Rose" or "Party Leader" stay names.
const PARTY =
  /^(?:the\s+)?(?:party|pcs|player\s+characters|players|adventurers|heroes)\s*($|[;:,.(—–])/i;

/** Whether `name` means the players' own group rather than an NPC (#6080). */
export function isPartyName(name: string): boolean {
  return PARTY.test(name.trim());
}

/**
 * The NPC holding an asset: empty when no one holds it or the party does, so
 * Stage 2 is not asked to create an NPC for the players (#6080).
 */
export function npcHolderName(heldBy: string): string {
  const holder = holderName(heldBy);
  return isPartyName(holder) ? "" : holder;
}
