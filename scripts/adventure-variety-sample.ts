#!/usr/bin/env bun
/**
 * Adventure variety sample (#6227).
 *
 * Writes the opening premise (first stage only) for each genre and tone, with
 * no seed text, and reports the words and names that keep coming back.
 *
 *   bun scripts/adventure-variety-sample.ts
 *   bun scripts/adventure-variety-sample.ts --genres "Pirate,Lancer" --json out.json
 *
 * Needs `bun run dev:proxy` with a provider key, as scripts/adventure-eval.ts
 * does, and spends real tokens: one small call per premise, 24 by default.
 */

import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildAdventurePrompt } from "../packages/generator-engine/src/public-adventure";
import { resolveAdventureScaleProfile } from "../packages/generator-engine/src/adventure/adventure-scale";
import { situationMessage } from "../packages/generator-engine/src/adventure/adventure-staged-prompts";
import { proxyComplete } from "./adventure-ab";
import { sessionTokenFromEnv } from "./idea-pattern-ab";

const GENRES =
  "Classic Fantasy,Dark Fantasy,Western,Cyberpunk,Space Opera,Cosmic Horror";
const TONES = "Tense,Grim,Whimsical,Heroic";
const SCALE = "One-Shot (Single Session)";
const CONCURRENCY = 8;

/** Words that carry no story: function words and the ones every premise uses. */
const COMMON = new Set(
  "about above across after against alive along and anyone around away back because been before begins behind being below beneath between beyond both cannot could does each even every everyone find first forcing from have help hold hold holds inside into keep keeps last leave leaves lose loses make makes making more most must need never next only onto open other over party people place public reach same second secretly sees still stop take takes than that their them then there these they third this those three through toward towards trapped turn turns under until what when where which while whole will with within without would your".split(
    " ",
  ),
);

export interface Premise {
  genre: string;
  tone: string;
  situation: Record<string, unknown>;
}

export interface Recurring {
  term: string;
  count: number;
  of: number;
}

/** A premise's own prose, without field names or the JSON around them. */
function prose(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object")
    return Object.entries(value)
      .filter(([key]) => key !== "status" && key !== "part")
      .map(([, v]) => prose(v))
      .join(". ");
  return "";
}

const singular = (word: string) => word.replace(/(?<=[a-z]{3}[^s])s$/, "");

/** Terms in at least `min` of the premises, counted once for each. */
function recurring(
  premises: readonly Premise[],
  termsOf: (text: string) => string[],
  min: number,
): Recurring[] {
  const counts = new Map<string, number>();
  for (const p of premises)
    for (const term of new Set(termsOf(prose(p.situation))))
      counts.set(term, (counts.get(term) ?? 0) + 1);
  return [...counts]
    .filter(([, count]) => count >= min)
    .map(([term, count]) => ({ term, count, of: premises.length }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
}

const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[a-z]{4,}/g) ?? [])
    .filter((w) => !COMMON.has(w))
    .map(singular);

/** Capitalised words that do not open a sentence. */
const namesOf = (text: string) =>
  (text.match(/(?<=[a-z,'’] )[A-Z][a-z]{2,}/g) ?? []).filter(
    (w) => !COMMON.has(w.toLowerCase()),
  );

/** Words in more than half of each genre's premises. */
export function recurringByGenre(
  premises: readonly Premise[],
): Map<string, Recurring[]> {
  const genres = [...new Set(premises.map((p) => p.genre))];
  return new Map(
    genres.map((genre) => {
      const own = premises.filter((p) => p.genre === genre);
      const min = Math.floor(own.length / 2) + 1;
      return [genre, recurring(own, wordsOf, Math.max(2, min))];
    }),
  );
}

/** Names that turn up in three or more premises of any genre. */
export const recurringNames = (premises: readonly Premise[]): Recurring[] =>
  recurring(premises, namesOf, 3);

/** Premises that mention a bell or a ledger, the two old habits. */
export const mentions = (premises: readonly Premise[], word: string): number =>
  premises.filter((p) =>
    new RegExp(`\\b${word}s?\\b`, "i").test(prose(p.situation)),
  ).length;

const REQUIRED_SITUATION_FIELDS = [
  "title",
  "summary",
  "throughline",
  "initialSituation",
  "primaryObjective",
] as const;

export function parseSituation(reply: string): Record<string, unknown> {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end < start) {
    throw new Error("Invalid situation reply: missing JSON object");
  }
  const parsed: unknown = JSON.parse(reply.slice(start, end + 1));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid situation JSON: expected a plain object");
  }
  const situation = parsed as Record<string, unknown>;
  for (const field of REQUIRED_SITUATION_FIELDS) {
    const value = situation[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new Error(
        `Invalid situation JSON: missing required string "${field}"`,
      );
    }
  }
  if (situation.assets !== undefined && !Array.isArray(situation.assets)) {
    throw new Error('Invalid situation JSON: "assets" must be an array');
  }
  if (
    situation.keyPeople !== undefined &&
    !Array.isArray(situation.keyPeople)
  ) {
    throw new Error('Invalid situation JSON: "keyPeople" must be an array');
  }
  return situation;
}

async function writePremise(
  complete: ReturnType<typeof proxyComplete>,
  genre: string,
  tone: string,
): Promise<Premise> {
  const options = { genre, tone, scale: SCALE };
  const prompt = buildAdventurePrompt(options);
  const profile = resolveAdventureScaleProfile(SCALE);
  const reply = await complete(
    prompt.systemInstruction,
    situationMessage(prompt, "", options, profile),
  );
  return { genre, tone, situation: parseSituation(reply) };
}

const list = (items: readonly Recurring[]) =>
  items.map((i) => `${i.term} ${i.count}/${i.of}`).join(", ") || "none";

export function report(premises: readonly Premise[]): string {
  return [
    `${premises.length} premises`,
    ...premises.map(
      (p) => `- ${p.genre} / ${p.tone}: ${String(p.situation.title)}`,
    ),
    "",
    "Words in more than half of a genre's premises:",
    ...[...recurringByGenre(premises)].map(
      ([g, items]) => `- ${g}: ${list(items)}`,
    ),
    "",
    `Names in three or more premises: ${list(recurringNames(premises))}`,
    `Bells: ${mentions(premises, "bell")}. Ledgers: ${mentions(premises, "ledger")}.`,
  ].join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      proxy: { type: "string", default: "http://localhost:8787" },
      genres: { type: "string", default: GENRES },
      tones: { type: "string", default: TONES },
      json: { type: "string" },
    },
  });
  const complete = proxyComplete(values.proxy, fetch, {
    sessionToken: await sessionTokenFromEnv(values.proxy),
  });
  const jobs = values.genres
    .split(",")
    .flatMap((genre) =>
      values.tones.split(",").map((tone) => ({ genre, tone })),
    );
  const premises: Premise[] = [];
  const failed: string[] = [];
  const next = jobs.values();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (const { genre, tone } of next)
        try {
          premises.push(await writePremise(complete, genre, tone));
        } catch (error) {
          failed.push(`${genre} / ${tone}: ${String(error)}`);
        }
    }),
  );
  if (values.json)
    await writeFile(values.json, JSON.stringify(premises, null, 2));
  console.log(report(premises));
  // Say so rather than report on a smaller sample as if it were the whole one.
  if (failed.length > 0) {
    console.error(`${failed.length} failed:\n${failed.join("\n")}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
