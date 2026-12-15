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
  type NpcIdentityQuery,
} from "@codex/adventure-artwork-engine";
import type { ApprovedNpcIdentityHandoff } from "@codex/adventure-artwork-engine/npc-identity";
import { creatureConfig } from "generator-engine/public-creature";
import { dungeonConfig } from "generator-engine/public-dungeon-constants";
import {
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
} from "generator-engine/public-npc-constants";
import { settlementConfig } from "generator-engine/public-settlement-constants";
import { socialHubConfig } from "generator-engine/public-social-hub-config";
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

export type PublicSubjectType = "npc" | "monster" | "location";

export interface PublicGeneratorSubject {
  type: PublicSubjectType;
  cues: string[];
  demographicCues: Array<
    "female" | "male" | "androgynous" | "young" | "adult" | "aged"
  >;
  identityHints?: IdentityHints;
  npcIdentity?: NpcIdentityQuery;
  display?: {
    subject: {
      type: string;
      title: string;
      labels: string[];
      cues: string[];
    };
    theme: string;
  };
}

export interface PublicGeneratorBatch {
  genre: string;
  subjects: PublicGeneratorSubject[];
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

const ALL_SETTLEMENT_SIZES = Object.values(
  settlementConfig.sizesByGenre,
).flatMap((entries) => entries.map((entry) => entry.name));

const ALL_SETTLEMENT_ENVIRONMENTS = Object.values(
  settlementConfig.environmentsByGenre,
).flat();

const ALL_SOCIAL_HUB_VENUES = Object.values(
  socialHubConfig.venueTypesByGenre,
).flat();

interface CuratedFormSelections {
  fields: string[];
  skipKeys: Set<string>;
}

function pickConfirmedCurated(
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

function pickAllowlistedCurated(
  value: unknown,
  allowed: readonly string[],
  key: string,
  confirmedBuiltIn: boolean | undefined,
  out: string[],
  skipKeys: Set<string>,
) {
  if (
    confirmedBuiltIn !== false &&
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
  fields: string[],
  skipKeys: Set<string>,
) {
  const theme = String(form.theme ?? "");
  const allowedRoles = [
    ...(npcThemeConfig.roles[theme] ?? npcConfig.roles),
    ...(npcThemeConfig.backgrounds[theme] ?? npcConfig.backgrounds),
  ];
  const allowedAncestries = isHumanOnlyNpcTheme(theme)
    ? []
    : (npcThemeConfig.ancestries[theme] ?? npcConfig.races);
  pickConfirmedCurated(
    form.role,
    allowedRoles,
    "role",
    provenance?.role,
    fields,
    skipKeys,
  );
  pickConfirmedCurated(
    form.ancestry,
    allowedAncestries,
    "ancestry",
    provenance?.ancestry,
    fields,
    skipKeys,
  );
}

const SCI_FI_SHIP_GENRES = new Set([
  "Sci-Fi",
  "Space Opera",
  "Optimistic Exploration Sci-Fi",
  "Space Opera Resistance",
]);

function collectAllowlistedSpecs(
  record: Record<string, unknown> | undefined,
  specs: ReadonlyArray<readonly [string, readonly string[]]>,
  fields: string[],
  skipKeys: Set<string>,
) {
  if (!record) return;
  for (const [key, allowed] of specs) {
    pickAllowlistedCurated(
      record[key],
      allowed,
      key,
      undefined,
      fields,
      skipKeys,
    );
  }
}

function curatedDndOrVillainSelections(
  slug: ValidSlug,
  forms: Partial<Forms>,
  fields: string[],
  skipKeys: Set<string>,
) {
  if (slug === "dnd-npc" && forms.dndNpc) {
    pickConfirmedCurated(
      forms.dndNpc.role,
      npcConfig.roles,
      "role",
      forms.curatedSelections?.dndNpc?.role,
      fields,
      skipKeys,
    );
    pickConfirmedCurated(
      forms.dndNpc.race,
      npcConfig.races,
      "race",
      forms.curatedSelections?.dndNpc?.race,
      fields,
      skipKeys,
    );
  } else if (slug === "bbeg-generator" && forms.villain) {
    pickConfirmedCurated(
      forms.villain.archetype,
      VILLAIN_CURATED_ARCHETYPES,
      "archetype",
      forms.curatedSelections?.villain?.archetype,
      fields,
      skipKeys,
    );
  }
}

const WORLD_CURATED_SPECS: Partial<
  Record<
    ValidSlug,
    readonly [keyof Forms, ReadonlyArray<readonly [string, readonly string[]]>]
  >
> = {
  settlement: [
    "settlement",
    [
      ["size", ALL_SETTLEMENT_SIZES],
      ["environment", ALL_SETTLEMENT_ENVIRONMENTS],
    ],
  ],
  "social-hub": ["socialHub", [["venueType", ALL_SOCIAL_HUB_VENUES]]],
  creature: [
    "creature",
    [
      ["category", creatureConfig.categories],
      ["size", creatureConfig.sizes],
    ],
  ],
  "dungeon-generator": ["dungeon", [["purpose", dungeonConfig.purposes]]],
};

function curatedFormSelections(
  slug: ValidSlug,
  forms: Partial<Forms>,
): CuratedFormSelections {
  const fields: string[] = [];
  const skipKeys = new Set<string>();

  if (slug === "npc" && forms.npc) {
    curatedNpcSelections(
      forms.npc,
      forms.curatedSelections?.npc,
      fields,
      skipKeys,
    );
    return { fields, skipKeys };
  }
  curatedDndOrVillainSelections(slug, forms, fields, skipKeys);
  const worldSpec = WORLD_CURATED_SPECS[slug];
  if (worldSpec) {
    const [formKey, specs] = worldSpec;
    collectAllowlistedSpecs(
      forms[formKey] as Record<string, unknown> | undefined,
      specs,
      fields,
      skipKeys,
    );
  } else if (slug === "tavern") {
    fields.push("tavern");
  } else if (
    slug === "ship-generator" &&
    SCI_FI_SHIP_GENRES.has(String(forms.ship?.genre))
  ) {
    fields.push("starship");
  }

  return { fields, skipKeys };
}

/** Returns sanitized curated cues for `LibraryPicture.subject.cues` (#5977). */
export function curatedArtworkCues(
  slug: ValidSlug,
  forms: Partial<Forms>,
): string[] {
  const curated = curatedFormSelections(slug, forms);
  return sanitizePublicGeneratorCues({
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

const DISPLAY_SLUGS = new Set<string>([
  "npc",
  "dnd-npc",
  "settlement",
  "tavern",
  "dungeon-generator",
]);

function scrubCuratedAndVisual(
  _type: PublicSubjectType,
  curatedFields: readonly unknown[],
  visualCues: readonly unknown[] | undefined,
  output: GeneratorOutput,
  userText: readonly string[],
  blockedNames: readonly unknown[],
): string[] {
  return sanitizePublicGeneratorCues({
    curatedFields,
    visualCues,
    title: output.title,
    blockedNames,
    generatedText: [output.title, output.summary, output.content, output.lore],
    userText,
  });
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
  const locCues = scrubCuratedAndVisual(
    "location",
    [business.identity?.type],
    output.visualCues,
    output,
    userText,
    blockedNames,
  );
  const npcCues = scrubCuratedAndVisual(
    "npc",
    [business.leadership?.role],
    output.visualCues,
    output,
    userText,
    blockedNames,
  );
  return [
    { type: "location", cues: locCues, demographicCues: [] },
    {
      type: "npc",
      cues: npcCues,
      demographicCues: extractDemographicCues(output.visualCues ?? []),
    },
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
      [npc?.role],
      output.visualCues,
      output,
      userText,
      blockedNames,
    ),
    demographicCues: extractDemographicCues(output.visualCues ?? []),
  }));
}

function projectSingleSubject(
  slug: ValidSlug,
  type: PublicGeneratorSubject["type"],
  output: GeneratorOutput,
  curatedFields: readonly unknown[],
  userText: readonly string[],
  theme: string,
): PublicGeneratorSubject {
  const labels = [...output.labels, ...(output.visualCues ?? [])]
    .slice(0, 24)
    .filter((l): l is string => typeof l === "string" && l.length <= 48);
  const cues = scrubCuratedAndVisual(
    type,
    curatedFields,
    output.visualCues,
    output,
    userText,
    [],
  );
  const demographicCues =
    type === "npc"
      ? extractDemographicCues([...(output.visualCues ?? []), ...labels])
      : [];
  const display = DISPLAY_SLUGS.has(slug)
    ? {
        subject: {
          type: slug,
          title: output.title,
          labels,
          cues,
        },
        theme,
      }
    : undefined;
  return {
    type,
    cues: cues.filter(
      (cue) =>
        normalizeArtworkCue(cue) !== undefined &&
        !isNpcGenderCue(cue) &&
        !isNpcAgeCue(cue),
    ),
    demographicCues,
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

    return { genre, subjects };
  };
}
