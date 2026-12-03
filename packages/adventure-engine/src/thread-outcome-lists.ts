/** Append non-empty, distinct strings without trimming or truncating existing entries. */
export function pushUniqueBounded(
  target: readonly string[],
  items: readonly string[],
  limit: number,
): string[] {
  const next = [...target];
  for (const item of items) {
    if (next.length >= limit) break;
    if (!item || next.includes(item)) continue;
    next.push(item);
  }
  return next;
}
