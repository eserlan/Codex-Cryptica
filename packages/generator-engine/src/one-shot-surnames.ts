/**
 * Shared surnames in a one-shot's cast (#6298). Players read a shared surname
 * as a clue, so two people have one only when the adventure says how they are
 * related.
 */

import { parsePersonName } from "./adventure/adventure-cast-names";
import type {
  OneShotAdventure,
  OneShotGap,
  OneShotNpc,
} from "./one-shot-types";

const KIN =
  /\b(?:brothers?|sisters?|siblings?|twins?|(?:step|half-|grand|god)?(?:mother|father|parent|child|children|son|daughter|brother|sister)s?|cousins?|aunts?|uncles?|nieces?|nephews?|wife|wives|husbands?|spouses?|widow(?:er)?s?|married|marriage|in-laws?|kin|kinsman|kinswoman|relatives?|related|relation|famil(?:y|ies)|descend\w+|ancestors?|heirs?|adopted)\b/i;
/** "Brother Vale" is a title, not a relationship. */
const KIN_TITLE = /\b(?:Brother|Sister|Father|Mother)\s+(?=\p{Lu})/gu;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (sentence: string, word: string) =>
  new RegExp(`(?<!\\p{L})${escape(word)}(?!\\p{L})`, "iu").test(sentence);

/** The name without an alias ("Sella Marr, posing as …") or a place ("Tom of Marsh"). */
function nameOf(npc: OneShotNpc) {
  const name = npc.name.split(/,|\s\(|\s(?:of|from)\s/i)[0];
  const parsed = parsePersonName(name);
  return parsed?.surname
    ? { npc, given: parsed.given, surname: parsed.surname }
    : undefined;
}

type Named = NonNullable<ReturnType<typeof nameOf>>;

/** Accents and case are gone from parsed names; do the same to the text. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}+/gu, "");

/** Every sentence of text under `value`. */
function sentencesIn(value: unknown): string[] {
  if (typeof value === "string") {
    return plain(value.replace(KIN_TITLE, "")).split(/(?<=[.!?])\s+/);
  }
  return value && typeof value === "object"
    ? Object.values(value).flatMap(sentencesIn)
    : [];
}

/** Somewhere the text ties the two together as family. */
function related(a: Named, b: Named, all: string[]): boolean {
  const inProfile = (own: Named, other: Named) =>
    sentencesIn({ ...own.npc, name: "" }).some(
      (s) => KIN.test(s) && mentions(s, other.given),
    );
  const family = new RegExp(
    `\\b(?:House ${escape(a.surname)}|${escape(a.surname)} (?:family|clan|house|siblings|brothers|sisters|twins|heirs?)|the ${escape(a.surname)}s)\\b`,
    "i",
  );
  return (
    inProfile(a, b) ||
    inProfile(b, a) ||
    all.some(
      (s) =>
        family.test(s) ||
        (KIN.test(s) && mentions(s, a.given) && mentions(s, b.given)),
    )
  );
}

export function checkSurnames(adventure: OneShotAdventure): OneShotGap[] {
  const people = adventure.npcs.flatMap((n) => nameOf(n) ?? []);
  const pairs = people.flatMap((a, i) =>
    people
      .slice(i + 1)
      .filter((b) => b.surname === a.surname && b.given !== a.given)
      .map((b) => [a, b] as const),
  );
  if (!pairs.length) return [];
  const all = sentencesIn(adventure);
  return pairs
    .filter(([a, b]) => !related(a, b, all))
    .map(([a, b]) => ({
      area: "npc",
      id: b.npc.id,
      message: `${a.npc.name} and ${b.npc.name} share a surname, and players will take it as a clue. Say in their profiles how they are related.`,
    }));
}
