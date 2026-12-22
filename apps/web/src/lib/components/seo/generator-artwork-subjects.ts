import {
  canonicalizeIdentityHints,
  IdentityHintsSchema,
  type IdentityHints,
} from "@codex/adventure-artwork-engine/gaps-contract";
import {
  isNpcAgeCue,
  isNpcGenderCue,
  normalizeArtworkCue,
  normalizeKnownArtworkCue,
  sanitizePublicGeneratorCues,
  suppressCoveredComponentCues,
  type NpcIdentityQuery,
} from "@codex/adventure-artwork-engine";
import type { ApprovedNpcIdentityHandoff } from "@codex/adventure-artwork-engine/npc-identity";
import { isHumanOnlyNpcTheme } from "generator-engine/public-npc-constants";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import {
  DISPLAY_SLUGS,
  IDENTITY_PROVENANCE_KEYS,
  SLUG_FORM_KEY,
  curatedFormSelections,
  type GeneratorSubjectForms,
} from "./curated-artwork-specs";
import {
  buildPublicNpcIdentityCapture,
  type PublicNpcGeneratorOutput,
  type PublicNpcIdentityForms,
} from "./generator-npc-identity";
import type { ValidSlug } from "./generator-slugs";
import {
  ADVENTURE_COVER_SLUGS,
  adventureUserText,
  projectAdventureCoverSubjects,
} from "./generator-adventure-cover";

type Forms = GeneratorSubjectForms;

export type PublicSubjectType = "npc" | "monster" | "location";

export interface PublicGeneratorSubject {
  type: PublicSubjectType;
  cues: string[];
  demographicCues: Array<
    "female" | "male" | "androgynous" | "young" | "adult" | "aged"
  >;
  featureCues?: string[];
  settingCues?: string[];
  moodCues?: string[];
  timeCues?: string[];
  identityHints?: IdentityHints;
  npcIdentity?: NpcIdentityQuery;
  display?: {
    subject: {
      type: string;
      title: string;
      labels: string[];
      cues: string[];
      demographicCues?: string[];
      featureCues?: string[];
      settingCues?: string[];
      moodCues?: string[];
      timeCues?: string[];
    };
    theme: string;
  };
}

export interface PublicGeneratorBatch {
  genre: string;
  subjects: PublicGeneratorSubject[];
  /** Adventure cover cues are local-only until an informed telemetry opt-in exists. */
  telemetryAllowed?: boolean;
}

function single(genre: unknown, type: PublicSubjectType, ...fields: unknown[]) {
  return { genre, type, fields };
}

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
    single(
      f.creature.genre,
      "monster",
      f.creature.category,
      f.creature.size,
      f.creature.habitat,
    ),
  "alien-race": (f: Forms) =>
    single(
      f.alienRace.genre,
      "monster",
      f.alienRace.bodyPlan,
      f.alienRace.homeEnvironment,
    ),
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
  "adventure-generator": (f: Forms) => single(f.adventure.genre, "location"),
  "adventure-idea-generator": (f: Forms) =>
    single(f.adventure.genre, "location"),
} satisfies Partial<
  Record<ValidSlug, (forms: Forms, theme: string) => ReturnType<typeof single>>
>;

/** Returns sanitized curated cues for `LibraryPicture.subject.cues` (#5977). */
export function curatedArtworkCues(
  slug: ValidSlug,
  forms: Partial<Forms>,
): string[] {
  const curated = curatedFormSelections(slug, forms);
  return sanitizePublicGeneratorCues({
    ...(slug === "creature" || slug === "alien-race"
      ? { type: "monster" as const }
      : {}),
    curatedFields: curated.fields,
  });
}

function typedText(
  slug: ValidSlug,
  forms: Partial<Forms>,
  skipKeys: ReadonlySet<string>,
): string[] {
  const formKey = SLUG_FORM_KEY[slug];
  if (!formKey) return [];
  const activeForm = forms[formKey];
  if (!activeForm || typeof activeForm !== "object") return [];
  const out: string[] = [];
  const visit = (value: unknown, depth: number, key?: string) => {
    if (depth === 1 && key && skipKeys.has(key)) return;
    if (typeof value === "string") out.push(value);
    else if (depth < 2 && value && typeof value === "object") {
      for (const [innerKey, inner] of Object.entries(value)) {
        visit(inner, depth + 1, innerKey);
      }
    }
  };
  visit(activeForm, 0);
  return out;
}

type GenderCue = "female" | "male" | "androgynous";
type AgeCue = "young" | "adult" | "aged";

function extractDemographicCues(
  labels: readonly unknown[],
): Array<GenderCue | AgeCue> {
  const cues = labels
    .filter((raw): raw is string => typeof raw === "string")
    .map((raw) => normalizeKnownArtworkCue(raw))
    .filter((cue): cue is string => cue !== undefined);
  const gender = cues.find(isNpcGenderCue) as GenderCue | undefined;
  const age = cues.find(isNpcAgeCue) as AgeCue | undefined;
  return [...(gender ? [gender] : []), ...(age ? [age] : [])];
}

const explicitSlotValues = (slot: {
  status: string;
  values: readonly string[];
}) =>
  slot.status === "explicit" && slot.values.length > 0
    ? slot.values.slice(0, 2)
    : undefined;

const explicitSlotValue = (slot: { status: string; value?: string | null }) =>
  slot.status === "explicit" && slot.value ? slot.value : undefined;

function toIdentityHints(
  handoff: ApprovedNpcIdentityHandoff | undefined,
): IdentityHints | undefined {
  if (!handoff) return undefined;
  const entries: Array<[string, unknown]> = [
    ["nationality", explicitSlotValues(handoff.nationality)],
    ["culturalHeritage", explicitSlotValues(handoff.culturalHeritage)],
    ["complexion", explicitSlotValue(handoff.visualAppearance.complexion)],
    ["hairColour", explicitSlotValues(handoff.visualAppearance.hairColour)],
    ["hairTexture", explicitSlotValue(handoff.visualAppearance.hairTexture)],
  ];
  const defined = entries.filter(([, value]) => value !== undefined);
  if (defined.length === 0) return undefined;
  const parsed = IdentityHintsSchema.safeParse(Object.fromEntries(defined));
  return parsed.success ? canonicalizeIdentityHints(parsed.data) : undefined;
}

function toNpcIdentityQuery(
  handoff: ApprovedNpcIdentityHandoff | undefined,
): NpcIdentityQuery | undefined {
  if (!handoff) return undefined;
  return {
    nationality: [...handoff.nationality.values],
    nationalityStatus: handoff.nationality.status,
    culturalHeritage: [...handoff.culturalHeritage.values],
    culturalHeritageStatus: handoff.culturalHeritage.status,
    complexion: handoff.visualAppearance.complexion.value,
    complexionStatus: handoff.visualAppearance.complexion.status,
    hairColour: [...handoff.visualAppearance.hairColour.values],
    hairColourStatus: handoff.visualAppearance.hairColour.status,
    hairTexture: handoff.visualAppearance.hairTexture.value,
    hairTextureStatus: handoff.visualAppearance.hairTexture.status,
  };
}

/**
 * Local-only identity projection for eligible public NPC generators (#5959).
 */
export function capturePublicNpcIdentity(
  slug: ValidSlug,
  forms: PublicNpcIdentityForms,
  _theme: string,
) {
  const curated = curatedFormSelections(slug, forms as Partial<Forms>);
  const identitySkipKeys = new Set(curated.skipKeys);
  const entry = IDENTITY_PROVENANCE_KEYS[slug];
  if (entry) {
    const prov = forms.curatedSelections?.[entry[0]] as
      | Record<string, boolean | undefined>
      | undefined;
    for (const key of entry[1]) {
      if (prov?.[key] === true) identitySkipKeys.add(key);
    }
  }
  const userText = typedText(slug, forms as Partial<Forms>, identitySkipKeys);
  return buildPublicNpcIdentityCapture(slug, forms, userText);
}

function scrubCuratedAndVisual(
  type: PublicSubjectType,
  curatedFields: readonly unknown[],
  visualCues: readonly unknown[] | undefined,
  output: GeneratorOutput,
  userText: readonly string[],
  blockedNames: readonly unknown[],
  allowSpaceToKebab = false,
): string[] {
  return sanitizePublicGeneratorCues({
    type,
    curatedFields,
    visualCues,
    title: output.title,
    blockedNames,
    generatedText: [output.title, output.summary, output.content, output.lore],
    userText,
    ...(allowSpaceToKebab ? { allowSpaceToKebab } : {}),
  });
}

function projectBusinessSubject(
  type: PublicSubjectType,
  roleOrType: unknown,
  output: GeneratorOutput,
  userText: readonly string[],
  blockedNames: readonly unknown[],
  demographicCues: PublicGeneratorSubject["demographicCues"],
): PublicGeneratorSubject {
  return {
    type,
    cues: scrubCuratedAndVisual(
      type,
      [],
      [roleOrType, ...(output.visualCues ?? [])],
      output,
      userText,
      blockedNames,
    ),
    demographicCues,
  };
}

function projectBusinessSubjects(
  output: GeneratorOutput,
  userText: readonly string[],
): PublicGeneratorSubject[] {
  const business = output.business;
  if (!business) return [];
  const staff = (business.staff ?? []).slice(0, 24);
  const relationships = (business.relationships ?? []).slice(0, 24);
  const blockedNames = [
    business.identity?.name,
    business.leadership?.name,
    ...staff.map((m) => m?.name),
    ...relationships.map((r) => r?.name),
  ];
  const demographicCues = extractDemographicCues(output.visualCues ?? []);
  return [
    projectBusinessSubject(
      "location",
      business.identity?.type,
      output,
      userText,
      blockedNames,
      [],
    ),
    projectBusinessSubject(
      "npc",
      business.leadership?.role,
      output,
      userText,
      blockedNames,
      demographicCues,
    ),
  ];
}

function projectOneShotSubjects(
  output: GeneratorOutput,
  userText: readonly string[],
): PublicGeneratorSubject[] {
  const npcs = output.oneShot?.npcs?.slice(0, 24) ?? [];
  const blockedNames = npcs.map((npc) => npc?.name);
  return npcs.map((npc) => ({
    type: "npc" as const,
    cues: scrubCuratedAndVisual(
      "npc",
      [],
      [npc?.role, ...(output.visualCues ?? [])],
      output,
      userText,
      blockedNames,
    ),
    demographicCues: extractDemographicCues(output.visualCues ?? []),
  }));
}

type CategorizedCueFields = Pick<
  PublicGeneratorSubject,
  "featureCues" | "settingCues" | "moodCues" | "timeCues"
>;

const CATEGORIZED_FIELD_PAIRS = [
  ["features", "featureCues"],
  ["setting", "settingCues"],
  ["mood", "moodCues"],
  ["time", "timeCues"],
] as const;

function collectCategorizedFields(
  type: PublicSubjectType,
  groups: GeneratorOutput["visualCueGroups"],
  output: GeneratorOutput,
  userText: readonly string[],
): CategorizedCueFields {
  if (!groups) return {};
  const result: CategorizedCueFields = {};
  for (const [groupKey, subjectKey] of CATEGORIZED_FIELD_PAIRS) {
    const values = groups[groupKey];
    if (!values?.length) continue;
    const scrubbed = scrubCuratedAndVisual(
      type,
      [],
      values,
      output,
      userText,
      [],
      true,
    ).filter((cue) => normalizeArtworkCue(cue) !== undefined);
    if (scrubbed.length) result[subjectKey] = scrubbed;
  }
  return result;
}

function filterSubjectCues(
  type: PublicSubjectType,
  rawCues: readonly string[],
): string[] {
  return rawCues.filter((cue) => {
    if (normalizeArtworkCue(cue) === undefined) return false;
    return type !== "npc" || (!isNpcGenderCue(cue) && !isNpcAgeCue(cue));
  });
}

function buildDisplaySubject(
  slug: ValidSlug,
  output: GeneratorOutput,
  labels: string[],
  cues: string[],
  demographicCues: PublicGeneratorSubject["demographicCues"],
  categorizedFields: CategorizedCueFields,
  hasGroups: boolean,
  theme: string,
): PublicGeneratorSubject["display"] {
  if (!DISPLAY_SLUGS.has(slug)) return undefined;
  return {
    subject: {
      type: slug,
      title: output.title,
      labels,
      cues,
      ...(hasGroups && demographicCues.length ? { demographicCues } : {}),
      ...categorizedFields,
    },
    theme,
  };
}

function dedupeNonMonsterCues(
  type: PublicSubjectType,
  cues: readonly string[],
): string[] {
  return type === "monster" ? [...cues] : suppressCoveredComponentCues(cues);
}

function projectSingleSubject(
  slug: ValidSlug,
  type: PublicGeneratorSubject["type"],
  output: GeneratorOutput,
  curatedFields: readonly unknown[],
  userText: readonly string[],
  theme: string,
): PublicGeneratorSubject {
  const groups = type === "npc" ? output.visualCueGroups : undefined;
  const primaryVisualCues = groups
    ? [...(groups.primary ?? []), ...(groups.demographics ?? [])]
    : output.visualCues;
  const labels = [...output.labels, ...(primaryVisualCues ?? [])]
    .slice(0, 24)
    .filter((l): l is string => typeof l === "string" && l.length <= 48);
  const rawCues = scrubCuratedAndVisual(
    type,
    curatedFields,
    primaryVisualCues,
    output,
    userText,
    [],
    type === "npc",
  );
  const cues = dedupeNonMonsterCues(type, filterSubjectCues(type, rawCues));
  const demographicCues =
    type === "npc"
      ? extractDemographicCues([
          ...(groups?.demographics ?? []),
          ...(primaryVisualCues ?? []),
          ...labels,
        ])
      : [];
  const categorizedFields = collectCategorizedFields(
    type,
    groups,
    output,
    userText,
  );
  const displayCues = groups ? cues : dedupeNonMonsterCues(type, rawCues);
  const display = buildDisplaySubject(
    slug,
    output,
    labels,
    displayCues,
    demographicCues,
    categorizedFields,
    Boolean(groups),
    theme,
  );
  return {
    type,
    cues,
    demographicCues,
    ...categorizedFields,
    display,
  };
}

export function captureGenerator(slug: ValidSlug, forms: Forms, theme: string) {
  if (!Object.hasOwn(adapters, slug)) return;
  const { genre, type } = adapters[slug as keyof typeof adapters](forms, theme);
  if (typeof genre !== "string") return;
  const curated = curatedFormSelections(slug, forms);
  const userText = typedText(slug, forms, curated.skipKeys);
  const projectIdentity = capturePublicNpcIdentity(
    slug,
    forms as PublicNpcIdentityForms,
    theme,
  );
  return (output: GeneratorOutput): PublicGeneratorBatch | undefined => {
    if (!output.title?.trim() || !output.content?.trim()) return;
    const identityProjection = projectIdentity?.(
      output as PublicNpcGeneratorOutput,
    );
    const handoffs = identityProjection?.handoffs ?? [];

    let subjects: PublicGeneratorSubject[];
    if (slug === "business") {
      subjects = projectBusinessSubjects(output, userText);
    } else if (slug === "one-shot-adventure-generator") {
      subjects = projectOneShotSubjects(output, userText);
    } else if (ADVENTURE_COVER_SLUGS.has(slug)) {
      subjects = projectAdventureCoverSubjects(
        output,
        adventureUserText(forms.adventure),
      );
    } else {
      subjects = [
        projectSingleSubject(
          slug,
          type,
          output,
          curated.fields,
          userText,
          theme,
        ),
      ];
    }

    let npcIndex = 0;
    subjects = subjects.map((subject) => {
      if (subject.type !== "npc") return subject;
      const handoff = handoffs[npcIndex++];
      if (!handoff) return subject;
      const identityHints = toIdentityHints(handoff);
      const npcIdentity = toNpcIdentityQuery(handoff);
      return {
        ...subject,
        ...(identityHints ? { identityHints } : {}),
        ...(npcIdentity ? { npcIdentity } : {}),
      };
    });

    return {
      genre,
      subjects,
      ...(ADVENTURE_COVER_SLUGS.has(slug) ? { telemetryAllowed: false } : {}),
    };
  };
}
