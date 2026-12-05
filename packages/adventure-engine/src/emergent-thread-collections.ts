export const MAX_EMERGENT_THREADS = 16;

export const MAX_THREAD_TOKENS = 16;

export const MAX_THREAD_IDS = 24;

export const MAX_THREAD_FACTS = 32;

export const MAX_THREAD_QUESTIONS = 8;

export const MAX_THREAD_CONSEQUENCES = 12;

export const MAX_THREAD_GM_DEVS = 8;

export function pushBoundedUnique(
  target: string[],
  items: readonly (string | undefined)[],
  limit: number,
): string[] {
  const next = [...target];
  for (const item of items) {
    if (next.length >= limit) break;
    const trimmed = item?.trim();
    if (!trimmed || next.includes(trimmed)) continue;
    next.push(trimmed);
  }
  return next;
}

export function countOverlap(
  a: readonly string[],
  b: readonly string[],
): number {
  const setB = new Set(b);
  let count = 0;
  for (const token of a) {
    if (setB.has(token)) count += 1;
  }
  return count;
}
