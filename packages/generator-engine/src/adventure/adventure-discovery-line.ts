/**
 * Plain-wording clue text that keeps a discovery's places on the page:
 * "Text. Found at: Place A, Place B. Opens: Place C."
 *
 * The skeleton's `foundAt` and `opens` are structure; the page must show them
 * so the table can see where each clue is found. Parts that are empty, or
 * already worded in the text, are left out so a re-render never repeats them.
 */

const FOUND_AT = /\bfound at:/i;
const OPENS = /\bopens:/i;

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
  const parts = [body.trim()];
  if (places.length > 0 && !FOUND_AT.test(body)) {
    parts.push(`Found at: ${places.join(", ")}.`);
  }
  if (unlocks.length > 0 && !OPENS.test(body)) {
    parts.push(`Opens: ${unlocks.join(", ")}.`);
  }
  return parts.filter(Boolean).join(" ");
}
