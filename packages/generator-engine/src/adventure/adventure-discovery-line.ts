/**
 * Parses legacy trailing clue place clauses out of a discovery line:
 * "Text. Found at: Place A, Place B. Opens: Place C."
 *
 * Empty parts are omitted when absent so callers can fall back to guessing
 * from prose or reading structured `foundAt` / `opens` fields.
 */

/** Clauses written by legacy drafts: "Found at: ..." then "Opens: ..." at the end. */
const FOUND_AT_CLAUSE = /\s*\bFound at:[\s\S]*?(?=\s*\bOpens:|$)/i;
const OPENS_CLAUSE = /\s*\bOpens:[\s\S]*$/i;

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
