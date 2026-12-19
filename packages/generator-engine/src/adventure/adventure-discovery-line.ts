/**
 * Plain-wording clue text that keeps a discovery's places on the page:
 * "Text. Found at: Place A, Place B. Opens: Place C."
 *
 * The skeleton's `foundAt` and `opens` are structure; the page must show them
 * so the table can see where each clue is found. Empty parts are left out; an existing
 * "Found at:" or "Opens:" clause is replaced by the structured values.
 */

/** Clauses this helper writes: "Found at: ..." then "Opens: ..." at the end. */
const FOUND_AT_CLAUSE = /\s*\bFound at:[\s\S]*?(?=\s*\bOpens:|$)/i;
const OPENS_CLAUSE = /\s*\bOpens:[\s\S]*$/i;

function names(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const name = typeof item === "string" ? item.trim() : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

export function discoveryBodyWithPlaces(
  body: string,
  foundAt: unknown,
  opens: unknown,
): string {
  const places = names(foundAt);
  const unlocks = names(opens);
  // The structured values are authoritative: they replace any clause the
  // text already carries, so a stale clause never contradicts them and a
  // second render gives the same line.
  let main = body;
  if (places.length > 0) main = main.replace(FOUND_AT_CLAUSE, "");
  if (unlocks.length > 0) main = main.replace(OPENS_CLAUSE, "");
  const parts = [main.trim()];
  if (places.length > 0) parts.push(`Found at: ${places.join(", ")}.`);
  if (unlocks.length > 0) parts.push(`Opens: ${unlocks.join(", ")}.`);
  return parts.filter(Boolean).join(" ");
}
