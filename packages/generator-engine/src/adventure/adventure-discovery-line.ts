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
    // The clause adds its own full stop, so a name must not bring another.
    const name =
      typeof item === "string" ? item.replace(/[\s.]+$/, "").trim() : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

const formatList = (items: readonly string[]) => {
  if (!items.some((item) => item.includes(","))) return items.join(", ");
  if (items.length === 1) return `"${items[0]}"`;
  return items
    .map((item) =>
      item.includes(";") || item.includes('"')
        ? `"${item.replace(/"/g, '""')}"`
        : item,
    )
    .join("; ");
};

function splitList(raw: string, separator: ";" | ","): string[] {
  const items: string[] = [];
  let item = "";
  let quoted = false;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index]!;
    if (char === '"') {
      if (quoted && raw[index + 1] === '"') {
        item += '"';
        index += 1;
      } else {
        quoted = !quoted;
        item += char;
      }
    } else if (char === separator && !quoted) {
      items.push(item);
      item = "";
    } else {
      item += char;
    }
  }
  items.push(item);
  return items;
}

const labelledList = (clause: string, label: RegExp) => {
  const raw = clause
    .replace(label, "")
    .replace(/\.\s*$/, "")
    .trim();
  const sep = raw.includes(";") ? ";" : ",";
  return splitList(raw, sep)
    .map((n) =>
      n
        .trim()
        .replace(/^"([\s\S]*)"$/, (_match, value: string) =>
          value.replace(/""/g, '"'),
        )
        .trim(),
    )
    .filter(Boolean);
};

/**
 * Reads the labelled clauses this helper writes back out of a clue line.
 * `foundAt` and `opens` are undefined when their label is absent, so callers
 * can fall back to guessing from prose. A name with an internal period
 * ("St. Orlen's Shrine") stays whole; quoted list items may contain separators.
 */
export function readDiscoveryClauses(raw: string): {
  body: string;
  foundAt?: string[];
  opens?: string[];
} {
  const found = FOUND_AT_CLAUSE.exec(raw)?.[0];
  const opens = OPENS_CLAUSE.exec(raw)?.[0];
  let body = raw;
  if (found) body = body.replace(FOUND_AT_CLAUSE, "");
  if (opens) body = body.replace(OPENS_CLAUSE, "");
  return {
    body: body.trim(),
    ...(found ? { foundAt: labelledList(found, /^\s*Found at:/i) } : {}),
    ...(opens ? { opens: labelledList(opens, /^\s*Opens:/i) } : {}),
  };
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
  if (places.length > 0) parts.push(`Found at: ${formatList(places)}.`);
  if (unlocks.length > 0) parts.push(`Opens: ${formatList(unlocks)}.`);
  return parts.filter(Boolean).join(" ");
}
