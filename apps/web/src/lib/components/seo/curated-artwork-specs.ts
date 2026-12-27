import { alienRaceConfig } from "generator-engine/public-alien-race-constants";
import { creatureConfig } from "generator-engine/public-creature-constants";
import { dungeonConfig } from "generator-engine/public-dungeon-constants";
import {
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
} from "generator-engine/public-npc-constants";
import { settlementConfig } from "generator-engine/public-settlement-constants";
import { socialHubConfig } from "generator-engine/public-social-hub-config";
import { villainConfig } from "generator-engine/public-villain";
import type { ValidSlug } from "./generator-slugs";
import type { GenerationContext } from "./generator-page-generation";
import type { CuratedSelectionProvenance } from "./generator-page-form-props";
import type { PublicNpcIdentityForms } from "./generator-npc-identity";

export type GeneratorSubjectForms = Pick<
  GenerationContext,
  | "npc"
  | "dndNpc"
  | "settlement"
  | "creature"
  | "alienRace"
  | "socialHub"
  | "ship"
  | "dungeon"
  | "villain"
  | "oneShot"
  | "business"
  | "adventure"
> & {
  curatedSelections?: CuratedSelectionProvenance;
};

const SLUG_FORM_KEY: Partial<Record<ValidSlug, keyof GeneratorSubjectForms>> = {
  npc: "npc",
  "dnd-npc": "dndNpc",
  settlement: "settlement",
  "social-hub": "socialHub",
  creature: "creature",
  "alien-race": "alienRace",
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

const ALL_CREATURE_HABITATS = [
  ...new Set([
    ...creatureConfig.habitats,
    ...Object.values(creatureConfig.habitatByTheme).flat(),
  ]),
].filter((value) => value !== "Random");

const SCI_FI_SHIP_GENRES = new Set([
  "Sci-Fi",
  "Space Opera",
  "Optimistic Exploration Sci-Fi",
  "Space Opera Resistance",
]);

const WORLD_CURATED_SPECS: Partial<
  Record<
    ValidSlug,
    readonly [
      keyof GeneratorSubjectForms,
      ReadonlyArray<readonly [string, readonly string[]]>,
    ]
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
      ["habitat", ALL_CREATURE_HABITATS],
    ],
  ],
  "alien-race": [
    "alienRace",
    [
      ["bodyPlan", alienRaceConfig.bodyPlans],
      ["homeEnvironment", alienRaceConfig.homeEnvironments],
    ],
  ],
  "dungeon-generator": ["dungeon", [["purpose", dungeonConfig.purposes]]],
};

export const DISPLAY_SLUGS = new Set<string>([
  "npc",
  "dnd-npc",
  "settlement",
  "tavern",
  "dungeon-generator",
]);

/** Short visual taxonomy selectors routed to guarded `customConceptText` when user-typed. */
const CUSTOM_TAXONOMY_KEYS: Partial<Record<ValidSlug, ReadonlySet<string>>> = {
  npc: new Set(["ancestry", "role"]),
  "dnd-npc": new Set(["race", "role"]),
  "bbeg-generator": new Set(["archetype"]),
  settlement: new Set(["environment"]),
  creature: new Set(["habitat"]),
  "social-hub": new Set(["venueType"]),
  "dungeon-generator": new Set(["purpose"]),
};

export const IDENTITY_PROVENANCE_KEYS: Partial<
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

export interface CuratedFormSelections {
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
  form: NonNullable<GeneratorSubjectForms["npc"]>,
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
  forms: Partial<GeneratorSubjectForms>,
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

function skipBuiltInCreatureKeys(
  creature: NonNullable<GeneratorSubjectForms["creature"]> | undefined,
  skipKeys: Set<string>,
) {
  if (!creature) return;
  const builtInOnly: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["genre", creatureConfig.genres],
    ["threatLevel", creatureConfig.threatLevels],
    ["temperament", creatureConfig.temperaments],
    ["ecologicalRole", creatureConfig.ecologicalRoles],
  ];
  const record = creature as Record<string, unknown>;
  for (const [key, allowed] of builtInOnly) {
    const value = record[key];
    if (typeof value === "string" && allowed.includes(value)) {
      skipKeys.add(key);
    }
  }
}

function skipBuiltInAlienKeys(
  alienRace: NonNullable<GeneratorSubjectForms["alienRace"]> | undefined,
  skipKeys: Set<string>,
) {
  if (!alienRace) return;
  const builtInOnly: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["genre", alienRaceConfig.genres],
    ["generationMode", alienRaceConfig.generationModes],
    ["psychology", alienRaceConfig.psychologies],
    ["socialOrganisation", alienRaceConfig.socialOrganisations],
    ["technologyLevel", alienRaceConfig.technologyLevels],
    ["relationToOutsiders", alienRaceConfig.relationsToOutsiders],
  ];
  const record = alienRace as Record<string, unknown>;
  for (const [key, allowed] of builtInOnly) {
    const value = record[key];
    if (typeof value === "string" && allowed.includes(value)) {
      skipKeys.add(key);
    }
  }
}

export function curatedFormSelections(
  slug: ValidSlug,
  forms: Partial<GeneratorSubjectForms>,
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
    if (slug === "creature") skipBuiltInCreatureKeys(forms.creature, skipKeys);
    if (slug === "alien-race") skipBuiltInAlienKeys(forms.alienRace, skipKeys);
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

function visitTypedFormValues(
  slug: ValidSlug,
  forms: Partial<GeneratorSubjectForms>,
  skipKeys: ReadonlySet<string>,
  onValue: (value: string, depth: number, key?: string) => void,
): void {
  const formKey = SLUG_FORM_KEY[slug];
  if (!formKey) return;
  const activeForm = forms[formKey];
  if (!activeForm || typeof activeForm !== "object") return;
  const visit = (value: unknown, depth: number, key?: string) => {
    if (depth === 1 && key && skipKeys.has(key)) return;
    if (typeof value === "string") onValue(value, depth, key);
    else if (depth < 2 && value && typeof value === "object") {
      for (const [innerKey, inner] of Object.entries(value)) {
        visit(inner, depth + 1, innerKey);
      }
    }
  };
  visit(activeForm, 0);
}

/** Collects all non-skipped user-typed form strings (strict identity extraction). */
export function typedText(
  slug: ValidSlug,
  forms: Partial<GeneratorSubjectForms>,
  skipKeys: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  visitTypedFormValues(slug, forms, skipKeys, (value) => out.push(value));
  return out;
}

/** Splits user-typed form strings into strict `freeFormUserText` and `customConceptText`. */
export function partitionUserText(
  slug: ValidSlug,
  forms: Partial<GeneratorSubjectForms>,
  skipKeys: ReadonlySet<string>,
): { freeFormUserText: string[]; customConceptText: string[] } {
  const taxonomyKeys = CUSTOM_TAXONOMY_KEYS[slug];
  const freeFormUserText: string[] = [];
  const customConceptText: string[] = [];
  visitTypedFormValues(slug, forms, skipKeys, (value, depth, key) => {
    if (depth === 1 && key && taxonomyKeys?.has(key)) {
      customConceptText.push(value);
    } else {
      freeFormUserText.push(value);
    }
  });
  return { freeFormUserText, customConceptText };
}
