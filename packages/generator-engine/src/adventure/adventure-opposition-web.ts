/**
 * Undirected `opposes` component helpers shared across Stage 2, Stage 3,
 * scenario analysis, and Horizon patching (#6425).
 *
 * Kept dependency-free so client bundles importing `adventure-scenario-analyzer`
 * do not pull in Stage 2 skeleton or genre tables.
 */

/** Sizes of every connected component in an undirected `opposes` adjacency map. */
export function opposesComponentSizes(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): number[] {
  const seen = new Set<string>();
  const sizes: number[] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    let size = 0;
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      size++;
      for (const next of adj.get(cur) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    sizes.push(size);
  }
  return sizes;
}

/** Whether any connected component of `opposes` links at least 3 actors. */
export function hasThreeActorWeb(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return opposesComponentSizes(adj).some((size) => size >= 3);
}

/**
 * Whether `opposes` forms at least two separate rivalry pairs (each size >= 2)
 * without reaching a 3+ actor component.
 */
export function hasSeparateRivalryPairs(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return (
    !hasThreeActorWeb(adj) &&
    opposesComponentSizes(adj).filter((size) => size >= 2).length >= 2
  );
}
