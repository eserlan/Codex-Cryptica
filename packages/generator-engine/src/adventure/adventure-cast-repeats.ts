/**
 * Dilemmas and agendas copied from one cast card to another (#6242). Copies
 * are retried once; a dilemma still on two cards is then kept on the first.
 */
import { asArray, asRecord } from "../llm-response-utils";
import { NEAR_DUPLICATE_OVERLAP, wordOverlap } from "./adventure-content-rules";

type Json = Record<string, unknown>;
interface Card {
  list: "npcs" | "keyLocations";
  index: number;
  name: string;
  text: string;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Mostly the same words, or exactly the same when too short to compare. */
const restates = (a: string, b: string): boolean =>
  plain(a) === plain(b) || wordOverlap(a, b) >= NEAR_DUPLICATE_OVERLAP;

function cards(
  cast: Json,
  list: Card["list"],
  read: (entry: Json) => string,
): Card[] {
  return asArray(cast[list])
    .map(asRecord)
    .map((entry, index) => ({
      list,
      index,
      name: text(entry.name) || `${list}[${index}]`,
      text: read(entry),
    }))
    .filter((card) => plain(card.text));
}

/** Each card that restates an earlier one, with the first it restates. */
function copies(all: readonly Card[]): { card: Card; of: Card }[] {
  return all.flatMap((card, i) => {
    const of = all.slice(0, i).find((c) => restates(c.text, card.text));
    return of ? [{ card, of }] : [];
  });
}

/** People first: a dilemma shared with a place stays with the person. */
const copiedDilemmas = (cast: Json) => {
  const dilemma = (entry: Json) => text(entry.dilemma);
  return copies([
    ...cards(cast, "npcs", dilemma),
    ...cards(cast, "keyLocations", dilemma),
  ]);
};

/** Dilemmas and agendas that restate another card's, for a retry. */
export function castRepeatProblems(cast: Json): string[] {
  const agenda = (entry: Json) => text(entry.agenda) || text(entry.goal);
  return [
    ...copiedDilemmas(cast).map(
      ({ card, of }) =>
        `"${card.name}" has the same dilemma as "${of.name}"; keep it on one of them and set the other's "dilemma" to ""`,
    ),
    ...copies(cards(cast, "npcs", agenda)).map(
      ({ card, of }) =>
        `"${card.name}" has the same agenda as "${of.name}"; give each their own stake, even in one faction`,
    ),
  ];
}

/** The cast with each copied dilemma cleared from all but its first card. */
export function withoutCopiedDilemmas(cast: Json): Json {
  const copied = copiedDilemmas(cast).map(({ card }) => card);
  if (copied.length === 0) return cast;
  const cleared = (list: Card["list"]) =>
    asArray(cast[list]).map((entry, i) =>
      copied.some((c) => c.list === list && c.index === i)
        ? { ...asRecord(entry), dilemma: "" }
        : entry,
    );
  return {
    ...cast,
    npcs: cleared("npcs"),
    keyLocations: cleared("keyLocations"),
  };
}
