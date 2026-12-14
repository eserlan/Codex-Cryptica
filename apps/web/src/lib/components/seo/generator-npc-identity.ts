import {
  NpcIdentityExtractor,
  type ApprovedNpcIdentityHandoff,
  type CuratedNpcIdentityFormInput,
  type ExplicitIdentityFieldsInput,
  type ExplicitNpcIdentityInput,
  type ExplicitVisualAppearanceInput,
  type ExtractedNpcIdentity,
} from "@codex/adventure-artwork-engine/npc-identity";
import { isHumanOnlyNpcTheme } from "generator-engine/public-npc-constants";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { CuratedSelectionProvenance } from "./generator-page-form-props";
import type { ValidSlug } from "./generator-slugs";
import type { GenerationContext } from "./generator-page-generation";

type IdentityFormExtras = {
  nationality?: unknown;
  culturalHeritage?: unknown;
  visualAppearance?: ExplicitVisualAppearanceInput | null;
  age?: unknown;
  genderPresentation?: unknown;
  location?: unknown;
};

export type PublicNpcIdentityForms = Pick<
  GenerationContext,
  "npc" | "dndNpc" | "villain" | "oneShot" | "business"
> & {
  npc: GenerationContext["npc"] & IdentityFormExtras;
  dndNpc: GenerationContext["dndNpc"] & IdentityFormExtras;
  villain: GenerationContext["villain"] & IdentityFormExtras;
  curatedSelections?: CuratedSelectionProvenance & {
    npc?: CuratedSelectionProvenance["npc"] &
      Partial<
        Record<"nationality" | "culturalHeritage" | "background", boolean>
      >;
    dndNpc?: CuratedSelectionProvenance["dndNpc"] &
      Partial<Record<"nationality" | "culturalHeritage", boolean>>;
    villain?: CuratedSelectionProvenance["villain"] &
      Partial<Record<"nationality" | "culturalHeritage", boolean>>;
  };
};

export type PublicNpcGeneratorOutput = GeneratorOutput & {
  npcIdentity?: ExplicitIdentityFieldsInput;
};

export interface PublicNpcIdentityProjection {
  readonly extracted: ExtractedNpcIdentity[];
  readonly handoffs: ApprovedNpcIdentityHandoff[];
}

const ELIGIBLE_SLUGS = new Set<ValidSlug>([
  "npc",
  "dnd-npc",
  "bbeg-generator",
  "one-shot-adventure-generator",
  "business",
]);

function pickCurated(value: unknown, confirmed: boolean | undefined): unknown {
  return confirmed === true ? value : undefined;
}

function isCustom(value: unknown, confirmed: boolean | undefined): boolean {
  return confirmed !== true && Boolean(value);
}

function curatedIdentityExtras(
  form: IdentityFormExtras,
  prov:
    | Partial<Record<"nationality" | "culturalHeritage", boolean>>
    | undefined,
): Partial<CuratedNpcIdentityFormInput> {
  return {
    nationality: pickCurated(form.nationality, prov?.nationality),
    isCustomNationality: isCustom(form.nationality, prov?.nationality),
    culturalHeritage: pickCurated(
      form.culturalHeritage,
      prov?.culturalHeritage,
    ),
    isCustomCulturalHeritage: isCustom(
      form.culturalHeritage,
      prov?.culturalHeritage,
    ),
    visualAppearance: form.visualAppearance,
    age: form.age,
    genderPresentation: form.genderPresentation,
  };
}

function resolveNpcRole(
  npc: PublicNpcIdentityForms["npc"],
  prov: NonNullable<PublicNpcIdentityForms["curatedSelections"]>["npc"],
) {
  if (prov?.role === true)
    return { specificRole: npc.role, isCustomRole: false };
  if (prov?.background === true) {
    return { specificRole: npc.background, isCustomRole: false };
  }
  return { specificRole: undefined, isCustomRole: Boolean(npc.role) };
}

function resolveNpcAncestry(
  npc: PublicNpcIdentityForms["npc"],
  prov: NonNullable<PublicNpcIdentityForms["curatedSelections"]>["npc"],
) {
  if (isHumanOnlyNpcTheme(String(npc.theme ?? ""))) {
    return { fantasyAncestry: "Human", isCustomAncestry: false };
  }
  return {
    fantasyAncestry: pickCurated(npc.ancestry, prov?.ancestry),
    isCustomAncestry: isCustom(npc.ancestry, prov?.ancestry),
  };
}

function buildCuratedNpcForm(
  forms: PublicNpcIdentityForms,
): CuratedNpcIdentityFormInput {
  const npc = forms.npc;
  const prov = forms.curatedSelections?.npc;
  return {
    ...resolveNpcRole(npc, prov),
    ...resolveNpcAncestry(npc, prov),
    ...curatedIdentityExtras(npc, prov),
  };
}

function buildCuratedDndNpcForm(
  forms: PublicNpcIdentityForms,
): CuratedNpcIdentityFormInput {
  const dndNpc = forms.dndNpc;
  const prov = forms.curatedSelections?.dndNpc;
  return {
    specificRole: pickCurated(dndNpc.role, prov?.role),
    isCustomRole: isCustom(dndNpc.role, prov?.role),
    fantasyAncestry: pickCurated(dndNpc.race, prov?.race),
    isCustomAncestry: isCustom(dndNpc.race, prov?.race),
    ...curatedIdentityExtras(dndNpc, prov),
  };
}

function buildCuratedVillainForm(
  forms: PublicNpcIdentityForms,
): CuratedNpcIdentityFormInput {
  const villain = forms.villain;
  const prov = forms.curatedSelections?.villain;
  const nonRandom = villain.archetype !== "Random";
  return {
    specificRole: nonRandom
      ? pickCurated(villain.archetype, prov?.archetype)
      : undefined,
    isCustomRole: nonRandom && isCustom(villain.archetype, prov?.archetype),
    ...curatedIdentityExtras(villain, prov),
  };
}

function optionalNpcIdentity(
  record: unknown,
): ExplicitIdentityFieldsInput | undefined {
  if (!record || typeof record !== "object") return undefined;
  const maybe = (record as { npcIdentity?: ExplicitIdentityFieldsInput })
    .npcIdentity;
  return maybe && typeof maybe === "object" ? maybe : undefined;
}

function mapOneShotNpcToInput(
  npc: NonNullable<
    NonNullable<PublicNpcGeneratorOutput["oneShot"]>["npcs"]
  >[number],
  allNames: readonly unknown[],
  sharedProse: readonly unknown[],
  userText: readonly string[],
): ExplicitNpcIdentityInput {
  return {
    origin: "public-one-shot",
    structuredOutput: {
      ...optionalNpcIdentity(npc),
      specificRole: npc?.role,
    },
    names: allNames,
    prose: [
      npc?.cues,
      npc?.motivation,
      npc?.knows,
      npc?.reaction,
      npc?.backstory,
      npc?.tactics,
      npc?.stopIf,
      npc?.limits,
      ...sharedProse,
    ],
    userText,
  };
}

function buildOneShotInputs(
  userText: readonly string[],
  output: PublicNpcGeneratorOutput,
  sharedProse: readonly unknown[],
): ExplicitNpcIdentityInput[] {
  const npcs = output.oneShot?.npcs?.slice(0, 24) ?? [];
  const allNames = [output.title, ...npcs.map((n) => n?.name)];
  return npcs.map((npc) =>
    mapOneShotNpcToInput(npc, allNames, sharedProse, userText),
  );
}

function buildBusinessInputs(
  forms: PublicNpcIdentityForms,
  userText: readonly string[],
  output: PublicNpcGeneratorOutput,
  sharedProse: readonly unknown[],
): ExplicitNpcIdentityInput[] {
  const business = output.business;
  if (!business) return [];
  const staff = (business.staff ?? []).slice(0, 24);
  const people = [business.leadership, ...staff].filter(Boolean);
  const allNames = [
    output.title,
    business.identity?.name,
    business.leadership?.name,
    ...staff.map((m) => m?.name),
    ...(business.relationships ?? []).slice(0, 24).map((r) => r?.name),
  ];
  return people.map((person) => ({
    origin: "public-business",
    structuredOutput: {
      ...optionalNpcIdentity(person),
      specificRole: person?.role,
    },
    names: allNames,
    upbringingOrLocations: [forms.business?.location],
    prose: [
      person?.goal,
      person?.style,
      person?.trait,
      person?.pressure,
      ...sharedProse,
    ],
    userText,
  }));
}

function buildInputsForOutput(
  slug: ValidSlug,
  forms: PublicNpcIdentityForms,
  userText: readonly string[],
  output: PublicNpcGeneratorOutput,
): ExplicitNpcIdentityInput[] {
  const sharedProse = [output.summary, output.content, output.lore];
  if (slug === "one-shot-adventure-generator") {
    return buildOneShotInputs(userText, output, sharedProse);
  }
  if (slug === "business") {
    return buildBusinessInputs(forms, userText, output, sharedProse);
  }

  const origin =
    slug === "npc"
      ? "public-npc"
      : slug === "dnd-npc"
        ? "public-dnd-npc"
        : "public-bbeg";
  const curatedForm =
    slug === "npc"
      ? buildCuratedNpcForm(forms)
      : slug === "dnd-npc"
        ? buildCuratedDndNpcForm(forms)
        : buildCuratedVillainForm(forms);

  const activeLocation =
    slug === "npc"
      ? forms.npc.location
      : slug === "dnd-npc"
        ? forms.dndNpc.location
        : forms.villain.location;

  return [
    {
      origin,
      curatedForm,
      structuredOutput: output.npcIdentity,
      visualCues: output.visualCues,
      labels: output.labels,
      names: [output.title],
      upbringingOrLocations: [activeLocation],
      prose: sharedProse,
      userText,
    },
  ];
}

/**
 * Local-only capture adapter for eligible public NPC generators (#5959).
 * Never queues or transmits telemetry to `GeneratorArtworkReporter`.
 */
export function buildPublicNpcIdentityCapture(
  slug: ValidSlug,
  forms: PublicNpcIdentityForms,
  userText: readonly string[],
  extractor = new NpcIdentityExtractor(),
) {
  if (!ELIGIBLE_SLUGS.has(slug)) return undefined;
  const snapshot: PublicNpcIdentityForms = {
    ...forms,
    npc: { ...forms.npc },
    dndNpc: { ...forms.dndNpc },
    villain: { ...forms.villain },
    oneShot: { ...forms.oneShot },
    business: forms.business ? { ...forms.business } : forms.business,
    curatedSelections: forms.curatedSelections
      ? Object.fromEntries(
          Object.entries(forms.curatedSelections).map(([group, fields]) => [
            group,
            fields && typeof fields === "object" ? { ...fields } : fields,
          ]),
        )
      : undefined,
  };
  const capturedUserText = [...userText];

  return (
    output: PublicNpcGeneratorOutput,
  ): PublicNpcIdentityProjection | undefined => {
    if (!output.title?.trim() || !output.content?.trim()) return undefined;
    const inputs = buildInputsForOutput(
      slug,
      snapshot,
      capturedUserText,
      output,
    );
    const extracted: ExtractedNpcIdentity[] = [];
    const handoffs: ApprovedNpcIdentityHandoff[] = [];
    for (const input of inputs) {
      const record = extractor.extract(input);
      if (!record) continue;
      extracted.push(record);
      const handoff = extractor.toHandoff(record);
      if (handoff) handoffs.push(handoff);
    }
    return { extracted, handoffs };
  };
}
