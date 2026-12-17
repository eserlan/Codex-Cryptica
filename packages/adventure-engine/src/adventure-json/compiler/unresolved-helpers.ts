import type { AdventureJsonUnresolved } from "../schema";
import type { ScopedIdAllocator } from "./id-allocator";

/** Record an unexpanded Horizon node without inventing missing lore. */
export function pushHorizonNotice(
  unresolved: AdventureJsonUnresolved[],
  alloc: ScopedIdAllocator,
  act: number,
  kind: string,
  title: string,
  relatedEntityId: string,
  section: string,
  anchor: string,
): void {
  unresolved.push({
    id: alloc.allocate("unresolved", `horizon-${relatedEntityId}`),
    code: "HORIZON_NODE_UNEXPANDED",
    message: `Act ${act} ${kind} "${title}" is a Horizon sketch; expand before detailed play if visited.`,
    relatedEntityId,
    context: "prepMode=horizon; detailState=horizon",
    epistemicStatus: "unresolved",
    sourceRef: { section, anchor },
  });
}

/** Record an unresolved reference link without fabricating a placeholder target. */
export function pushUnresolvedLink(
  unresolved: AdventureJsonUnresolved[],
  alloc: ScopedIdAllocator,
  ownerId: string,
  targetLabel: string,
  context: string,
): void {
  unresolved.push({
    id: alloc.allocate("unresolved", `link-${ownerId}-${targetLabel}`),
    code: "UNRESOLVED_LINK_TARGET",
    message: `Referenced target "${targetLabel}" could not be matched to a compiled entity.`,
    relatedEntityId: ownerId,
    context,
    epistemicStatus: "unresolved",
  });
}
