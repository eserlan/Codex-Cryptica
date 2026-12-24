/** Name matching shared by the staged Adventure Idea modules. */

import { asArray, asString } from "./llm-response-utils";
import { bannedNamesIn, ORDINARY_WORD_NAMES } from "./naming-policy";

/** Shared trimmed string & string-array extractors for Adventure modules. */
export const trimmedText = (v: unknown): string => asString(v).trim();
export const trimmedTexts = (v: unknown): string[] =>
  asArray(v).map(trimmedText).filter(Boolean);

/**
 * Shared cliché and session-reuse name check for Adventure modules. A listed
 * name that appears in `given` (the user's own text, or names an earlier stage
 * fixed) was not this draft's choice, so it is not reported (#6256). Listed
 * names that are also ordinary words are left to `ordinaryWordNameProblems`,
 * because these problems can reject a whole draft (#6338).
 */
export function collectBannedOrReusedNameProblems(
  names: readonly string[],
  avoid: readonly string[],
  given: readonly string[] = [],
): string[] {
  const problems: string[] = [];
  const nameList = [...names];
  const allowed = new Set(bannedNamesIn([...given], [...avoid]));
  const banned = bannedNamesIn(nameList).filter(
    (n) => !allowed.has(n) && !ORDINARY_WORD_NAMES.has(n),
  );
  const used = new Set(avoid.map((n) => n.trim()));
  if (banned.length > 0) {
    problems.push(`uses banned cliché names: ${banned.join(", ")}`);
  }
  const reused = bannedNamesIn(nameList, [...avoid]).filter(
    (n) =>
      !banned.includes(n) &&
      !allowed.has(n) &&
      (used.has(n) || !ORDINARY_WORD_NAMES.has(n)),
  );
  if (reused.length > 0) {
    problems.push(
      `reuses names already used elsewhere in this session: ${reused.join(", ")}`,
    );
  }
  return problems;
}

/** Soft problems: a person named with a listed ordinary word, such as "Orla Stone". */
export function ordinaryWordNameProblems(
  people: readonly string[],
  given: readonly string[] = [],
): string[] {
  const allowed = new Set(bannedNamesIn([...given]));
  const found = bannedNamesIn([...people]).filter(
    (n) => ORDINARY_WORD_NAMES.has(n) && !allowed.has(n),
  );
  return found.length > 0
    ? [
        `people use banned cliché names: ${found.join(", ")}; give each a new name everywhere it appears`,
      ]
    : [];
}

export function normName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Whether two names refer to the same thing: equal once case, "the" and
 * punctuation are ignored, or one contains the other ("Assay Office" and
 * "the Old Assay Office"). Containment needs at least 4 characters so a
 * short word cannot match everything.
 */
export function sameName(a: string, b: string): boolean {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && ` ${long} `.includes(` ${short} `);
}

/**
 * The item a name refers to: an exact match (as {@link normName} reads it)
 * wins over one that only contains the other, whatever the order. Otherwise
 * "Cinder Flats Auction Platform" would find "Cinder Flats" first.
 */
export function findNamed<T>(
  items: readonly T[],
  name: string,
  nameOf: (item: T) => string,
): T | undefined {
  const wanted = normName(name);
  if (!wanted) return undefined;
  return (
    items.find((item) => normName(nameOf(item)) === wanted) ??
    items.find((item) => sameName(nameOf(item), name))
  );
}
