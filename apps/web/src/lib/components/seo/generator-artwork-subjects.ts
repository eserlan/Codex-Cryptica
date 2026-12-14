import {
  extractCandidateWords,
  type GeneratedSubject,
} from "@codex/adventure-artwork-engine";
import { isHumanOnlyNpcTheme } from "generator-engine/public-npc-constants";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ValidSlug } from "./generator-slugs";
import type { GenerationContext } from "./generator-page-generation";

type Forms = Pick<
  GenerationContext,
  | "npc"
  | "dndNpc"
  | "settlement"
  | "creature"
  | "socialHub"
  | "ship"
  | "dungeon"
  | "villain"
  | "oneShot"
  | "business"
>;
type SubjectType = GeneratedSubject["type"];
function single(genre: unknown, type: SubjectType, ...fields: unknown[]) {
  return { genre, type, fields };
}
// Only capture fields read by the generator. Some form choices map to the same UI theme.
const adapters = {
  npc: (f: Forms) =>
    single(
      f.npc.theme,
      "npc",
      f.npc.role,
      isHumanOnlyNpcTheme(String(f.npc.theme ?? ""))
        ? undefined
        : f.npc.ancestry,
    ),
  "dnd-npc": (f: Forms) =>
    single("Fantasy", "npc", f.dndNpc.role, f.dndNpc.race),
  settlement: (f: Forms) =>
    single(
      f.settlement.genre,
      "location",
      f.settlement.size,
      f.settlement.environment,
    ),
  tavern: () => single("Fantasy", "location", "tavern"),
  "social-hub": (f: Forms) =>
    single(f.socialHub.genre, "location", f.socialHub.venueType),
  creature: (f: Forms) =>
    single(f.creature.genre, "monster", f.creature.category, f.creature.size),
  "dungeon-generator": (f: Forms) =>
    single(f.dungeon.genre, "location", f.dungeon.purpose),
  "bbeg-generator": (f: Forms, theme: string) =>
    single(theme, "npc", f.villain.archetype),
  "ship-generator": (f: Forms) =>
    single(
      f.ship.genre,
      "location",
      [
        "Sci-Fi",
        "Space Opera",
        "Optimistic Exploration Sci-Fi",
        "Space Opera Resistance",
      ].includes(String(f.ship.genre))
        ? "starship"
        : undefined,
    ),
  business: (f: Forms, theme: string) =>
    single(f.business?.genre || theme, "location"),
  "one-shot-adventure-generator": (f: Forms) => single(f.oneShot.genre, "npc"),
} satisfies Partial<
  Record<ValidSlug, (forms: Forms, theme: string) => ReturnType<typeof single>>
>;

/**
 * Every string the visitor could have typed or picked, two levels deep. Used
 * only to remove words, never as a source of candidates. Read at begin time so
 * edits made while the model is running are not missed.
 */
function typedText(forms: Forms): string[] {
  const out: string[] = [];
  const visit = (value: unknown, depth: number) => {
    if (typeof value === "string") out.push(value);
    else if (depth < 2 && value && typeof value === "object")
      for (const inner of Object.values(value)) visit(inner, depth + 1);
  };
  for (const form of Object.values(forms)) visit(form, 0);
  return out;
}

export function captureGenerator(slug: ValidSlug, forms: Forms, theme: string) {
  if (!Object.hasOwn(adapters, slug)) return;
  const { genre, type, fields } = adapters[slug as keyof typeof adapters](
    forms,
    theme,
  );
  if (typeof genre !== "string") return;
  const userText = typedText(forms);
  return (output: GeneratorOutput) => {
    if (!output.title?.trim() || !output.content?.trim()) return;
    const subjects = projectOutput(slug, type, fields, theme, output);
    // Candidates come only from the model's own visual cues. Labels, form
    // values and prose are never a source; they can only remove a word.
    const candidates = output.visualCues?.length
      ? extractCandidateWords({
          visualCues: output.visualCues,
          title: output.title,
          generatedText: [
            output.title,
            output.summary,
            output.content,
            output.lore,
          ],
          userText,
        })
      : [];
    return { genre, subjects, candidates, candidateType: type };
  };
}

function projectOutput(
  slug: ValidSlug,
  type: SubjectType,
  fields: unknown[],
  theme: string,
  output: GeneratorOutput,
): GeneratedSubject[] {
  if (slug === "business") {
    const business = output.business;
    if (!business) return [];
    return [
      { type: "location", fields: [business.identity.type] },
      { type: "npc", fields: [business.leadership.role] },
    ];
  }
  if (slug === "one-shot-adventure-generator") {
    return (
      output.oneShot?.npcs
        .slice(0, 24)
        .map((npc) => ({ type: "npc", fields: [npc.role] })) ?? []
    );
  }
  // Model-reported portrait cues (e.g. "female", "elderly") ride with the
  // labels; the engine keeps only reviewed vocabulary from either.
  const labels = [...output.labels, ...(output.visualCues ?? [])]
    .slice(0, 24)
    .filter((l) => typeof l === "string" && l.length <= 48);
  const display = [
    "npc",
    "dnd-npc",
    "settlement",
    "tavern",
    "dungeon-generator",
  ].includes(slug)
    ? {
        subject: { type: slug, title: output.title, labels },
        theme,
      }
    : undefined;
  return [{ type, fields: [...fields, ...labels], display }];
}
