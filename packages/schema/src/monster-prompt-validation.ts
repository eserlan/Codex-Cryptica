import type { NonNpcPromptCandidate } from "./admin-artwork";

const NUMBER_WORDS: ReadonlyMap<string, number> = new Map([
  ["one", 1],
  ["single", 1],
  ["sole", 1],
  ["two", 2],
  ["twin", 2],
  ["dual", 2],
  ["double", 2],
  ["three", 3],
  ["triple", 3],
  ["tri", 3],
  ["four", 4],
  ["quad", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["twelve", 12],
]);

const WORD_FOR_NUMBER: ReadonlyMap<number, string> = new Map([
  [1, "one|single|sole"],
  [2, "two|twin|dual|double"],
  [3, "three|triple|tri|trio"],
  [4, "four|quad|quadruple"],
  [5, "five"],
  [6, "six"],
  [7, "seven"],
  [8, "eight"],
  [9, "nine"],
  [10, "ten"],
  [12, "twelve"],
]);

const RELATIONAL_HEAD_TAIL_RE =
  /(?:^|-)(?:head|heads|headed|forebody|hindbody|hooves|hoof|hoofed|spine|tail|tailed|horns|horned|antlers|antlered|wings|claws|fangs|tentacles|eyes|legs|arms|jaws|maw|neck|carapace|shell)$/;

const TOKEN_EQUIVALENTS: Readonly<Record<string, readonly string[]>> = {
  split: ["split", "cloven", "cleft", "bifurcated", "forked"],
  serpent: ["serpent", "snake", "ophidian", "viper"],
  feathered: ["feathered", "feathers", "feather", "plumed", "plumage"],
  spine: ["spine", "spinal", "backbone", "ridge", "vertebrae"],
  hooves: ["hooves", "hoof", "hoofed"],
  hoof: ["hoof", "hooves", "hoofed"],
  hoofed: ["hoofed", "hoof", "hooves"],
  forebody: ["forebody", "forequarters", "chest", "shoulders", "front"],
  hind: ["hind", "hindquarters", "rear", "back"],
  head: ["head", "heads", "headed", "skull", "visage"],
  headed: ["headed", "head", "heads"],
  heads: ["heads", "head", "headed"],
  tail: ["tail", "tailed"],
  shoulder: ["shoulder", "shoulders"],
  pale: ["pale", "white", "ivory", "alabaster", "bleached", "ashen", "silver"],
  feline: ["feline", "lion", "lioness", "cat", "panther"],
};

const MODIFIER_SKIP = new Set(["main", "primary", "central", "total"]);

const HEAD_COUNT_PHRASE_RE =
  /\b(one|single|two|twin|dual|three|triple|four|quad|five|six|seven|eight|nine|ten|twelve|\d+)[-\s]+(?:distinct\s+)?heads?\b|\b(one|single|two|twin|dual|three|triple|four|quad|five|six|seven|eight|nine|ten|twelve|\d+)-headed\b/gi;

function parseCountToken(raw: string): number | undefined {
  const lower = raw.toLowerCase();
  if (/^\d+$/.test(lower)) return Number(lower);
  return NUMBER_WORDS.get(lower);
}

function expectedHeadCountFrom(cues: readonly string[]): number | undefined {
  for (const cue of cues) {
    if (cue === "headless") return 0;
    const match = /^([a-z]+)-(?:heads?-total|headed)$/.exec(cue);
    const n = match ? NUMBER_WORDS.get(match[1]!) : undefined;
    if (n !== undefined) return n;
  }
  return undefined;
}

function isHeadPartCue(cue: string): boolean {
  return /(?:^|-)(?:head|heads)$/.test(cue) || cue.includes("-headed-");
}

function checkHeadCount(
  prompt: string,
  requiredCues: readonly string[],
  issues: string[],
): void {
  const expected = expectedHeadCountFrom(requiredCues);
  if (expected === undefined) return;

  if (expected === 0) {
    const cleaned = prompt.replace(/\bheadless\b/gi, "");
    if (/\b(?:heads?|headed)\b/i.test(cleaned)) {
      issues.push("Headless monster prompt must not describe heads");
    }
    return;
  }

  let sawExpected = false;
  for (const match of prompt.matchAll(HEAD_COUNT_PHRASE_RE)) {
    const rawCount = match[1] ?? match[2] ?? "";
    const count = parseCountToken(rawCount);
    if (count === undefined) continue;
    if (count !== expected) {
      issues.push(
        `Prompt states ${count} head(s) instead of required ${expected}`,
      );
      return;
    }
    sawExpected = true;
  }

  const headPartCount = requiredCues.filter(isHeadPartCue).length;
  if (expected >= 2 && !sawExpected && headPartCount < expected) {
    const words = WORD_FOR_NUMBER.get(expected) ?? String(expected);
    const explicitRe = new RegExp(
      `\\b(?:${words}|${expected})\\b[^.;!?]{0,35}\\bheads?\\b|\\b(?:${words}|${expected})-headed\\b`,
      "i",
    );
    if (!explicitRe.test(prompt)) {
      issues.push(`Prompt must preserve exact count of ${expected} heads`);
    }
  }
}

function checkBodyPlanAndWings(
  prompt: string,
  requiredCues: readonly string[],
  issues: string[],
): void {
  const has = (cue: string) => requiredCues.includes(cue);
  const withoutWingless = prompt.replace(/\bwingless\b/gi, "");
  if (
    has("wingless") &&
    /\b(?:winged|wings?|pinions?)\b/i.test(withoutWingless)
  ) {
    issues.push("Wingless monster prompt must not include wings");
  }
  if (has("winged") && !/\b(?:winged|wings?|pinions?)\b/i.test(prompt)) {
    issues.push("Winged monster prompt must depict wings");
  }
  if (
    has("quadruped") &&
    /\b(?:biped|bipedal|two-legged|serpentine|limbless|legless)\b/i.test(prompt)
  ) {
    issues.push("Quadruped monster prompt contradicts four-legged body plan");
  }
  if (
    (has("biped") || has("bipedal")) &&
    /\b(?:quadruped|four-legged|six-legged|eight-legged|limbless|legless)\b/i.test(
      prompt,
    )
  ) {
    issues.push("Bipedal monster prompt contradicts two-legged body plan");
  }
  if (
    has("serpentine") &&
    /\b(?:quadruped|biped|bipedal|four-legged|two-legged)\b/i.test(prompt)
  ) {
    issues.push(
      "Serpentine monster prompt contradicts limbless/serpent body plan",
    );
  }
  if (
    has("amorphous") &&
    /\b(?:quadruped|biped|bipedal|four-legged|two-legged|skeletal|skeleton)\b/i.test(
      prompt,
    )
  ) {
    issues.push(
      "Amorphous monster prompt contradicts rigid skeletal/legged body plan",
    );
  }
}

function clauseMatchesGroups(
  clause: string,
  groups: readonly (readonly string[])[],
): boolean {
  return groups.every((alternatives) =>
    alternatives.some((word) => new RegExp(`\\b${word}\\b`, "i").test(clause)),
  );
}

function checkRelationalParts(
  prompt: string,
  requiredCues: readonly string[],
  issues: string[],
): void {
  const clauses = prompt
    .split(/[.!?\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const cue of requiredCues) {
    if (!cue.includes("-") || !RELATIONAL_HEAD_TAIL_RE.test(cue)) continue;
    if (expectedHeadCountFrom([cue]) !== undefined) continue;
    const tokens = cue
      .split("-")
      .filter((token) => token.length > 0 && !MODIFIER_SKIP.has(token));
    if (tokens.length < 2) continue;
    const groups = tokens.map((token) => TOKEN_EQUIVALENTS[token] ?? [token]);
    const satisfied =
      clauses.some((clause) => clauseMatchesGroups(clause, groups)) ||
      clauseMatchesGroups(prompt, groups);
    if (!satisfied) {
      issues.push(
        `Prompt omits required anatomical feature "${cue.replaceAll("-", " ")}"`,
      );
    }
  }

  if (
    requiredCues.includes("lioness-main-head") &&
    requiredCues.includes("ibex-shoulder-head") &&
    /\bhorned\s+lioness\b|\blioness\b[^.;!?]{0,40}\bibex\s+horns?\b/i.test(
      prompt,
    )
  ) {
    issues.push("Prompt relocates ibex horns onto the lioness head");
  }

  if (
    requiredCues.includes("split-hind-hooves") &&
    /\bhind\s+(?:paws|claws|talons)\b/i.test(prompt)
  ) {
    issues.push("Prompt replaces split hind hooves with paws/claws/talons");
  }
}

/** Validates monster-specific anatomical fidelity against required cues. */
export function collectMonsterAnatomyIssues(
  prompt: string,
  candidate: Partial<
    Pick<NonNpcPromptCandidate, "primaryCues" | "requiredAnatomyCues">
  >,
  issues: string[],
): void {
  const requiredCues =
    candidate.requiredAnatomyCues ?? candidate.primaryCues ?? [];
  if (requiredCues.length === 0) return;
  checkHeadCount(prompt, requiredCues, issues);
  checkBodyPlanAndWings(prompt, requiredCues, issues);
  checkRelationalParts(prompt, requiredCues, issues);
}
