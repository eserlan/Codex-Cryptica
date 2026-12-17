/** Name matching shared by the staged Adventure Idea modules. */

import { asArray, asString } from "./llm-response-utils";
import { bannedNamesIn } from "./naming-policy";

/** Shared trimmed string & string-array extractors for Adventure modules. */
export const trimmedText = (v: unknown): string => asString(v).trim();
export const trimmedTexts = (v: unknown): string[] =>
  asArray(v).map(trimmedText).filter(Boolean);

/** Shared cliché and session-reuse name check for Adventure modules. */
export function collectBannedOrReusedNameProblems(
  names: readonly string[],
  avoid: readonly string[],
): string[] {
  const problems: string[] = [];
  const nameList = [...names];
  const banned = bannedNamesIn(nameList);
  if (banned.length > 0) {
    problems.push(`uses banned cliché names: ${banned.join(", ")}`);
  }
  const reused = bannedNamesIn(nameList, [...avoid]).filter(
    (n) => !banned.includes(n),
  );
  if (reused.length > 0) {
    problems.push(
      `reuses names already used elsewhere in this session: ${reused.join(", ")}`,
    );
  }
  return problems;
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
