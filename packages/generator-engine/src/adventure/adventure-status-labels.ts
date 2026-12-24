/** Asset statuses are planning labels, not words for the page (#6334). */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";

type Json = Record<string, unknown>;

/** `part` with "the Essential First Crown" written as "the First Crown" everywhere. */
export function withoutStatusLabels(part: Json, situation: Json): Json {
  const names = asArray(situation.assets)
    .map((a) => text(asRecord(a).name).replace(/^the\s+/i, ""))
    .filter(Boolean)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (names.length === 0) return part;
  const labelled = new RegExp(
    `\\b(?:Essential|Expendable|Optional|Secretly Critical)\\s+(?=(?:${names.join("|")})\\b)`,
    "g",
  );
  const clean = (value: unknown): unknown => {
    if (typeof value === "string") return value.replace(labelled, "");
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, clean(v)]),
      );
    }
    return value;
  };
  return clean(part) as Json;
}
