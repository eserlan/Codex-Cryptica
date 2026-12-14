import {
  extractCandidateEntries,
  type CandidateEntry,
  type GeneratedSubject,
} from "@codex/adventure-artwork-engine";
import { toNpcIdentityDemand } from "@codex/adventure-artwork-engine/demand-identity";
import type { ApprovedNpcIdentityHandoff } from "@codex/adventure-artwork-engine/npc-identity";
import {
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
} from "generator-engine/public-npc-constants";
import { villainConfig } from "generator-engine/public-villain";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import {
  buildPublicNpcIdentityCapture,
  type PublicNpcGeneratorOutput,
  type PublicNpcIdentityForms,
} from "./generator-npc-identity";
import type { ValidSlug } from "./generator-slugs";
import type { GenerationContext } from "./generator-page-generation";
import type { CuratedSelectionProvenance } from "./generator-page-form-props";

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
> & {
  curatedSelections?: CuratedSelectionProvenance;
};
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

const SLUG_FORM_KEY: Partial<Record<ValidSlug, keyof Forms>> = {
  npc: "npc",
  "dnd-npc": "dndNpc",
  settlement: "settlement",
  "social-hub": "socialHub",
  creature: "creature",
  "dungeon-generator": "dungeon",
  "bbeg-generator": "villain",
  "ship-generator": "ship",
  business: "business",
  "one-shot-adventure-generator": "oneShot",
};

const VILLAIN_CURATED_ARCHETYPES = villainConfig.archetypes.filter(
  (archetype) => archetype !== "Random",
);

interface CuratedFormSelections {
  roles: string[];
  ancestries: string[];
  skipKeys: Set<string>;
}

function pickCurated(
  value: unknown,
  allowed: readonly string[],
  key: string,
  confirmedBuiltIn: boolean | undefined,
  out: string[],
  skipKeys: Set<string>,
) {
  if (
    confirmedBuiltIn === true &&
    typeof value === "string" &&
    allowed.includes(value)
  ) {
    out.push(value);
    skipKeys.add(key);
  }
}

function curatedNpcSelections(
  form: NonNullable<Forms["npc"]>,
  provenance: CuratedSelectionProvenance["npc"],
  roles: string[],
  ancestries: string[],
  skipKeys: Set<string>,
) {
  const theme = String(form.theme ?? "");
  const allowedRoles = npcThemeConfig.roles[theme] ?? npcConfig.roles;
  const allowedAncestries = isHumanOnlyNpcTheme(theme)
    ? []
    : (npcThemeConfig.ancestries[theme] ?? npcConfig.races);
  pickCurated(
    form.role,
    allowedRoles,
    "role",
    provenance?.role,
    roles,
    skipKeys,
  );
  pickCurated(
    form.ancestry,
    allowedAncestries,
    "ancestry",
    provenance?.ancestry,
    ancestries,
    skipKeys,
  );
}

function curatedDndNpcSelections(
  form: NonNullable<Forms["dndNpc"]>,
  provenance: CuratedSelectionProvenance["dndNpc"],
  roles: string[],
  ancestries: string[],
  skipKeys: Set<string>,
) {
  pickCurated(
    form.role,
    npcConfig.roles,
    "role",
    provenance?.role,
    roles,
    skipKeys,
  );
  pickCurated(
    form.race,
    npcConfig.races,
    "race",
    provenance?.race,
    ancestries,
    skipKeys,
  );
}

function curatedFormSelections(
  slug: ValidSlug,
  forms: Pick<Forms, "npc" | "dndNpc" | "villain" | "curatedSelections">,
): CuratedFormSelections {
  const roles: string[] = [];
  const ancestries: string[] = [];
  const skipKeys = new Set<string>();

  if (slug === "npc" && forms.npc) {
    curatedNpcSelections(
      forms.npc,
      forms.curatedSelections?.npc,
      roles,
      ancestries,
      skipKeys,
    );
  } else if (slug === "dnd-npc" && forms.dndNpc) {
    curatedDndNpcSelections(
      forms.dndNpc,
      forms.curatedSelections?.dndNpc,
      roles,
      ancestries,
      skipKeys,
    );
  } else if (slug === "bbeg-generator" && forms.villain) {
    pickCurated(
      forms.villain.archetype,
      VILLAIN_CURATED_ARCHETYPES,
      "archetype",
      forms.curatedSelections?.villain?.archetype,
      roles,
      skipKeys,
    );
  }

  return { roles, ancestries, skipKeys };
}

/**
 * Every string the visitor could have typed or picked in the active form, two
 * levels deep, excluding curated non-custom role/ancestry dropdown picks so
 * curated unmapped values can still surface as structured candidates.
 */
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
    else if (depth < 2 && value && typeof value === "object")
      for (const [innerKey, inner] of Object.entries(value))
        visit(inner, depth + 1, innerKey);
  };
  visit(activeForm, 0);
  return out;
}

interface StructuredOutputFields {
  roles: unknown[];
  curatedRoles: unknown[];
  curatedAncestries: unknown[];
  blockedNames: unknown[];
}

function businessStructuredFields(
  business: GeneratorOutput["business"],
): StructuredOutputFields {
  if (!business) {
    return {
      roles: [],
      curatedRoles: [],
      curatedAncestries: [],
      blockedNames: [],
    };
  }
  const staff = (business.staff ?? []).slice(0, 24);
  const relationships = (business.relationships ?? []).slice(0, 24);
  return {
    roles: [business.leadership?.role, ...staff.map((member) => member?.role)],
    curatedRoles: [],
    curatedAncestries: [],
    blockedNames: [
      business.identity?.name,
      business.leadership?.name,
      ...staff.map((member) => member?.name),
      ...relationships.map((rel) => rel?.name),
    ],
  };
}

function structuredOutputFields(
  slug: ValidSlug,
  output: GeneratorOutput,
  curated: CuratedFormSelections,
): StructuredOutputFields {
  if (slug === "one-shot-adventure-generator") {
    const npcs = output.oneShot?.npcs?.slice(0, 24) ?? [];
    return {
      roles: npcs.map((npc) => npc?.role),
      curatedRoles: [],
      curatedAncestries: [],
      blockedNames: npcs.map((npc) => npc?.name),
    };
  }
  if (slug === "business") {
    return businessStructuredFields(output.business);
  }
  return {
    roles: [],
    curatedRoles: curated.roles,
    curatedAncestries: curated.ancestries,
    blockedNames: [],
  };
}

function buildCandidateBatches(
  entries: readonly CandidateEntry[],
  visualType: SubjectType,
): Array<{ type: SubjectType; entries: CandidateEntry[] }> {
  if (!entries.length) return [];
  if (visualType === "npc") return [{ type: "npc", entries: [...entries] }];
  const structured = entries.filter(
    (entry) => entry.source === "role" || entry.source === "ancestry",
  );
  const visual = entries.filter((entry) => entry.source === "visual-cue");
  const batches: Array<{ type: SubjectType; entries: CandidateEntry[] }> = [];
  if (structured.length) batches.push({ type: "npc", entries: structured });
  if (visual.length) batches.push({ type: visualType, entries: visual });
  return batches;
}

const IDENTITY_PROVENANCE_KEYS: Partial<
  Record<
    ValidSlug,
    readonly [
      keyof NonNullable<PublicNpcIdentityForms["curatedSelections"]>,
      readonly string[],
    ]
  >
> = {
  npc: ["npc", ["nationality", "culturalHeritage", "background"]],
  "dnd-npc": ["dndNpc", ["nationality", "culturalHeritage"]],
  "bbeg-generator": ["villain", ["nationality", "culturalHeritage"]],
};

/**
 * Local-only identity projection for eligible public NPC generators (#5959).
 * Returned exclusively for local testing and #5960 handoff readiness; never
 * queued to `GeneratorArtworkReporter`.
 */
export function capturePublicNpcIdentity(
  slug: ValidSlug,
  forms: PublicNpcIdentityForms,
  _theme: string,
) {
  const curated = curatedFormSelections(slug, forms);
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
  const userText = typedText(slug, forms, identitySkipKeys);
  return buildPublicNpcIdentityCapture(slug, forms, userText);
}

function attachIdentityDemand(
  subjects: GeneratedSubject[],
  handoffs: readonly ApprovedNpcIdentityHandoff[] | undefined,
): GeneratedSubject[] {
  if (!handoffs?.length) return subjects;
  let npcIndex = 0;
  return subjects.map((subject) => {
    if (subject.type !== "npc") return subject;
    const handoff = handoffs[npcIndex++];
    const npcIdentity = handoff ? toNpcIdentityDemand(handoff) : null;
    return npcIdentity ? { ...subject, npcIdentity } : subject;
  });
}

function resolveCandidateState(
  slug: ValidSlug,
  output: GeneratorOutput,
  curated: CuratedFormSelections,
  type: SubjectType,
  userText: readonly string[],
) {
  const structured = structuredOutputFields(slug, output, curated);
  const hasCandidateInputs =
    Boolean(output.visualCues?.length) ||
    structured.roles.length > 0 ||
    structured.curatedRoles.length > 0 ||
    structured.curatedAncestries.length > 0;
  const candidateEntries = hasCandidateInputs
    ? extractCandidateEntries({
        visualCues: output.visualCues,
        roles: structured.roles,
        curatedRoles: structured.curatedRoles,
        curatedAncestries: structured.curatedAncestries,
        blockedNames: structured.blockedNames,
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
  const candidateBatches = buildCandidateBatches(candidateEntries, type);
  return {
    candidates: candidateEntries.map((entry) => entry.word),
    candidateEntries,
    candidateBatches,
    candidateType: candidateBatches[0]?.type ?? type,
  };
}

export function captureGenerator(slug: ValidSlug, forms: Forms, theme: string) {
  if (!Object.hasOwn(adapters, slug)) return;
  const { genre, type, fields } = adapters[slug as keyof typeof adapters](
    forms,
    theme,
  );
  if (typeof genre !== "string") return;
  const curated = curatedFormSelections(slug, forms);
  const userText = typedText(slug, forms, curated.skipKeys);
  const projectIdentity = capturePublicNpcIdentity(
    slug,
    forms as PublicNpcIdentityForms,
    theme,
  );
  return (output: GeneratorOutput) => {
    if (!output.title?.trim() || !output.content?.trim()) return;
    const rawSubjects = projectOutput(slug, type, fields, theme, output);
    const identityProjection = projectIdentity?.(
      output as PublicNpcGeneratorOutput,
    );
    const subjects = attachIdentityDemand(
      rawSubjects,
      identityProjection?.handoffs,
    );
    return {
      genre,
      subjects,
      ...resolveCandidateState(slug, output, curated, type, userText),
    };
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
