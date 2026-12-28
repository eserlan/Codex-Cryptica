import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { seeded } from "./business-test-helpers";
import {
  CampaignGeneratorService,
  assertValidLanguageFallback,
  composeDraftVaultFields,
  DraftSaveError,
  LanguageGenerationError,
  type GeneratorVaultGateway,
} from "./campaign-generator-service";
import {
  type AIGeneratorGateway,
  type GeneratedDraft,
  type GeneratorRunRequest,
  UnsupportedGeneratorError,
} from "./campaign-generator-types";
import {
  GeneratorSession,
  buildGeneratorLoreEntries,
  draftToAcceptedEntity,
} from "./generator-session";
import { generateLanguageLocal } from "./public-language";
import {
  VALID_CONCEPT,
  VALID_ENDING,
  VALID_ORGANISATION,
  VALID_PLAN,
} from "./villain-staged.fixtures";

function run(
  generatorId: GeneratorRunRequest["generatorId"],
  overrides: Partial<GeneratorRunRequest> = {},
): GeneratorRunRequest {
  return {
    generatorId,
    options: {},
    useAI: false,
    themeId: "workspace",
    ...overrides,
  };
}

function draft(overrides: Partial<GeneratedDraft> = {}): GeneratedDraft {
  return {
    title: "Kaeldar",
    entityType: "character",
    summary: "A guard.",
    lore: "Lore.",
    labels: ["Human"],
    sourceGeneratorId: "npc",
    templateApplied: false,
    ...overrides,
  };
}

function gateway(
  overrides: Partial<GeneratorVaultGateway> = {},
): GeneratorVaultGateway {
  return {
    canWrite: () => true,
    createEntity: vi.fn(async () => "entity-1"),
    addConnection: vi.fn(async () => undefined),
    ...overrides,
  };
}

function ctx(bannedNames: string[]): GeneratorRunRequest["vaultContext"] {
  return {
    categoryLabels: [],
    neighbors: [],
    worldSample: [],
    existingTitles: [],
    bannedNames,
    labelSuggestions: [],
    includedContext: [],
    applyTemplate: false,
  };
}

const testCouncilNames = ["A", "B", "C", "D", "E", "F", "G"];
function testCouncilFoundationLore(suffix = "") {
  return `### Voting Procedure\nSimple majority, 7 seats${suffix}.\n\n### Council Members\n${testCouncilNames
    .map(
      (name, index) =>
        `- **Councillor ${name}** (Member) — Initial stance: ${index < 4 ? "Support" : "Oppose"}. Would genuinely persuade them: a verified lasting settlement.`,
    )
    .join("\n")}`;
}
function testCouncilPaths(suffix = "") {
  const baseline = testCouncilNames
    .map(
      (name, index) =>
        `- **Councillor ${name}** — ${index < 4 ? "Support" : "Oppose"} — Reason: ${index < 4 ? "keeps the original position" : "carries over unchanged"}.`,
    )
    .join("\n");
  const best = testCouncilNames
    .map(
      (name) =>
        `- **Councillor ${name}** — Support — Reason: accepts the lasting settlement.`,
    )
    .join("\n");
  return `### Possible Paths\n#### 1. Smallest Viable Coalition\n${baseline}\nTally: Support 4, Oppose 3, Abstain 0, Undecided 0.\n#### 2. Broader Alternative\n${baseline}\nTally: Support 4, Oppose 3, Abstain 0, Undecided 0.\n#### 3. Costly Best Solution\n${best}\nTally: Support 7, Oppose 0, Abstain 0, Undecided 0.${suffix}`;
}

function richCtx(): GeneratorRunRequest["vaultContext"] {
  return {
    themeId: "fantasy",
    themeName: "Low Myth",
    currentDate: "1492",
    targetEntityType: "character",
    categoryLabels: [
      { id: "character", label: "Character" },
      { id: "faction", label: "Faction" },
      { id: "location", label: "Location" },
      { id: "item", label: "Item" },
    ],
    templateOutline:
      "## Summary\n## Motives\n## Secrets\n## Hooks\nUse these headings in order.",
    applyTemplate: true,
    sourceEntity: {
      id: "source-1",
      title: "Ash Market",
      type: "location",
      relationship: "origin",
      contentExcerpt:
        "A fire-scarred trading quarter where guild law is enforced by debt.",
      loreExcerpt: "The market bell is rung only when old contracts come due.",
      labels: ["district", "trade"],
    },
    neighbors: Array.from({ length: 5 }, (_, i) => ({
      id: `neighbor-${i}`,
      title: `Neighbor ${i}`,
      type: "character",
      relationship: "connected",
      contentExcerpt:
        "A politically connected figure tied to Ash Market's old contracts.",
      loreExcerpt: "Keeps careful notes on rivals, debts, and forbidden cargo.",
      labels: ["contact"],
    })),
    worldSample: Array.from({ length: 12 }, (_, i) => ({
      id: `world-${i}`,
      title: `World Anchor ${i}`,
      type: i % 2 === 0 ? "faction" : "location",
      contentExcerpt:
        "A campaign anchor with trade disputes, hidden alliances, old grudges, and unresolved hooks.",
      loreExcerpt:
        "Relevant world lore that should inform generated factions, NPCs, items, and places.",
      labels: ["world"],
    })),
    existingTitles: Array.from({ length: 20 }, (_, i) => `Existing Title ${i}`),
    bannedNames: ["Vane"],
    labelSuggestions: ["guild", "debt", "market", "rival"],
    includedContext: [
      "theme",
      "categories",
      "source",
      "neighbors",
      "world",
      "titles",
      "labels",
    ],
  };
}

function aiJson(title: string): string {
  return JSON.stringify({ title, summary: "s", lore: "l", labels: [] });
}

function languageAiJson(mutate?: (value: Record<string, any>) => void): string {
  const local = generateLanguageLocal(
    {
      genre: "Classic Fantasy",
      tone: "Lyrical & Vowel-rich",
      role: "Common Speech",
      structure: "Compound Words",
    },
    () => 0.42,
  );
  const value: Record<string, any> = {
    version: 1,
    title: local.title,
    summary: local.summary,
    labels: local.labels,
    profile: structuredClone(local.languageProfile),
  };
  value.profile.culture = {
    speakers: "River traders",
    usage: "Used for trade and navigation",
  };
  value.profile.lexicon = value.profile.lexicon.map(
    (entry: Record<string, any>, index: number) => ({
      ...entry,
      id: `word-${index}`,
      partOfSpeech: index === 0 ? "noun" : "verb",
      syllables: [entry.word],
      demonstrates: index === 0 ? ["sound-shape"] : undefined,
    }),
  );
  value.profile.phonology = {
    consonants: [
      ...value.profile.lexicon.map((entry: Record<string, any>) => entry.word),
      "qa",
    ],
    vowels: ["a"],
    phonotactics: ["Each test source is one declared surface unit."],
    syllablePatterns: ["C"],
    rhythm: "Even, with open syllables",
  };
  value.profile.rules = [
    {
      id: "sound-shape",
      domain: "phonology",
      description: "Sources use one declared surface unit.",
    },
    {
      id: "role-suffix",
      domain: "morphology",
      description: "The role suffix follows a lexical root.",
    },
    {
      id: "name-pattern",
      domain: "naming",
      description: "Personal names combine a root and role suffix.",
    },
    {
      id: "root-order",
      domain: "grammar",
      description: "Subjects precede actions in declarative clauses.",
    },
    {
      id: "formal-use",
      domain: "register",
      description: "The first phrase demonstrates formal use.",
    },
  ];
  value.profile.morphology = {
    wordFormation: "Compound roots take a final role marker.",
    suffixes: [{ sourceId: "keeper-suffix", form: "qa", meaning: "keeper" }],
    morphemes: [
      {
        id: "keeper-suffix",
        form: "qa",
        pronunciation: "kah",
        meaning: "keeper",
        kind: "suffix",
        syllables: ["qa"],
      },
    ],
  };
  value.profile.naming.personalNamePatterns = ["Root + role marker"];
  value.profile.naming.structuredPatterns = [
    {
      id: "person-root-role",
      use: "person",
      structure: value.profile.inputs.structure,
      slots: ["root", "role"],
    },
  ];
  value.profile.naming.examples = value.profile.lexicon
    .slice(0, 4)
    .map((entry: Record<string, any>) => ({
      name: `${entry.word}qa`,
      pronunciation: `${entry.pronunciation} kah`,
      meaning: `${entry.meaning} keeper`,
      use: "person",
      patternId: "person-root-role",
      components: [
        {
          slot: "root",
          surface: entry.word,
          pronunciation: entry.pronunciation,
          meaning: entry.meaning,
          sourceId: entry.id,
          syllables: entry.syllables,
        },
        {
          slot: "role",
          surface: "qa",
          pronunciation: "kah",
          meaning: "keeper",
          sourceId: "keeper-suffix",
          syllables: ["qa"],
        },
      ],
      demonstrates: ["role-suffix", "name-pattern"],
    }));
  value.title = value.profile.naming.examples[0].name;
  value.profile.grammar.examples = [0, 1, 2].map((index) => {
    const first = value.profile.lexicon[index];
    const second = value.profile.lexicon[index + 1];
    const translation = `${first.meaning} ${second.meaning}`;
    return {
      text: `${first.word} ${second.word}`,
      pronunciation: `${first.pronunciation} ${second.pronunciation}`,
      translation,
      literalTranslation: translation,
      construction: "declarative",
      components: [first, second].map(
        (entry: Record<string, any>, componentIndex: number) => ({
          slot: componentIndex === 0 ? "subject" : "action",
          surface: entry.word,
          pronunciation: entry.pronunciation,
          meaning: entry.meaning,
          sourceId: entry.id,
          syllables: entry.syllables,
        }),
      ),
      demonstrates: index === 0 ? ["root-order", "formal-use"] : ["root-order"],
    };
  });
  mutate?.(value);
  return JSON.stringify(value);
}

describe("generateDraft", () => {
  it("rejects direct tome generation when cancellation reaches the local fallback", async () => {
    const controller = new AbortController();
    const complete = vi.fn(async () => {
      controller.abort();
      return "invalid JSON";
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    await expect(
      svc.generateDraft(run("tome", { useAI: true }), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("rejects direct tome generation when the editorial pass rejects after cancellation", async () => {
    const controller = new AbortController();
    const content = [
      "### Physical Description & Format",
      "A clay tablet bound in twine.",
      "### Provenance & Transmission",
      "The temple archived the tablet after its scribe vanished.",
      "### Contents & Revelations",
      "A river-clay vessel must dry in open air. A later censor substituted water.",
      "### Risks & Costs of Study",
      "Adding water to the vessel releases its resident spirit.",
      "### Adventure Hooks",
      "1. Retrieve the vessel before the rite begins.",
    ].join("\n\n");
    const lore = [
      "### At the Table Reference",
      "Use the vessel as an investigation.",
      "### Ground Truth for the GM",
      "- **What the Book Claims**: Apply water.",
      "- **The Deception / Flaw**: The censor changed the method.",
      "- **The Objective Truth**: The vessel must dry in open air.",
      "- **Actionable Clue**: A scorch exposes the correction.",
      "### Connected Entities",
      "- **Author / Compiler**: A temple scribe.",
      "### Quick Checks & Mechanics",
      "- **The Failure Condition**: Water releases the spirit.",
    ].join("\n\n");
    const firstDraft = JSON.stringify({
      title: "The River-Clay Rite",
      summary: "A forbidden ritual tablet.",
      canonicalFacts: {
        centralRule: "Let the river-clay vessel dry in open air.",
        productionMethod: "Handwritten on a clay tablet.",
        errorSource: "A temple censor replaced drying with water.",
      },
      content,
      lore,
      labels: ["tome", "item"],
      connections: [],
    });
    const complete = vi
      .fn()
      .mockResolvedValueOnce(firstDraft)
      .mockImplementationOnce(async () => {
        controller.abort();
        throw new DOMException("Cancelled", "AbortError");
      });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    await expect(
      svc.generateDraft(run("tome", { useAI: true }), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("produces a draft for each supported generator with useAI false", async () => {
    const svc = new CampaignGeneratorService();
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      const d = await svc.generateDraft(run(id, { useAI: false }));
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.entityType.length).toBeGreaterThan(0);
      expect(d.sourceGeneratorId).toBe(id);
    }
  });

  it("throws for an unsupported generator id", async () => {
    const svc = new CampaignGeneratorService();
    await expect(svc.generateDraft(run("dragon" as never))).rejects.toThrow(
      UnsupportedGeneratorError,
    );
  });

  it("does not call the vault during generation", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    await svc.generateDraft(run("npc"));
    expect(vault.createEntity).not.toHaveBeenCalled();
    expect(vault.addConnection).not.toHaveBeenCalled();
  });

  it("raises a clear error instead of returning an invalid local language", () => {
    expect(() =>
      assertValidLanguageFallback({
        title: "Broken",
        summary: "Incomplete",
        lore: "",
        labels: ["language"],
      }),
    ).toThrow(LanguageGenerationError);
  });
});

describe("saveDraft", () => {
  it("creates an entity and returns its id", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const result = await svc.saveDraft({
      draft: draft(),
      createRelationship: false,
    });
    expect(result.entityId).toBe("entity-1");
    expect(result.relationshipCreated).toBe(false);
    expect(vault.createEntity).toHaveBeenCalledWith(
      "character",
      "Kaeldar",
      expect.objectContaining({ lore: "Lore.", labels: ["Human"] }),
    );
  });

  it("adds kind: 'language' to initialData when saving a language draft", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const result = await svc.saveDraft({
      draft: draft({ sourceGeneratorId: "language", entityType: "note" }),
      createRelationship: false,
    });
    expect(result.entityId).toBe("entity-1");
    expect(vault.createEntity).toHaveBeenCalledWith(
      "note",
      "Kaeldar",
      expect.objectContaining({ kind: "language" }),
    );
  });

  it("persists the canonical language profile with its version", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const generated = await svc.generateDraft(run("language"));

    await svc.saveDraft({
      draft: generated,
      createRelationship: false,
    });

    expect(vault.createEntity).toHaveBeenCalledWith(
      "note",
      generated.title,
      expect.objectContaining({
        kind: "language",
        languageProfileVersion: 1,
        languageProfile: generated.languageProfile,
      }),
    );
  });

  it("persists statSheet and systemId when saving a draft with mechanics", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const mockStatSheet = {
      templateId: "builtin-tov-npc",
      fields: [
        { id: "hp", label: "Hit Points", type: "counter" as const, value: 20 },
      ],
    };
    await svc.saveDraft({
      draft: draft({
        sourceGeneratorId: "npc",
        entityType: "character",
        systemId: "tales-of-the-valiant",
        statSheet: mockStatSheet,
      }),
      createRelationship: false,
    });

    expect(vault.createEntity).toHaveBeenCalledWith(
      "character",
      "Kaeldar",
      expect.objectContaining({
        systemId: "tales-of-the-valiant",
        statSheet: mockStatSheet,
      }),
    );
  });

  it("stores a dungeon summary as content and combines its document with GM lore", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    await svc.saveDraft({
      draft: draft({
        sourceGeneratorId: "dungeon",
        entityType: "location",
        summary: "A contested glass sanctuary.",
        content: "## History & Original Purpose\nForged by dragonfire.",
        lore: "## Central Secret / Boss Mystery\nA star sleeps below.",
        labels: ["dungeon", "location"],
      }),
      createRelationship: false,
    });

    expect(vault.createEntity).toHaveBeenCalledWith(
      "location",
      "Kaeldar",
      expect.objectContaining({
        content: "A contested glass sanctuary.",
        lore: "## History & Original Purpose\nForged by dragonfire.\n\n## Central Secret / Boss Mystery\nA star sleeps below.",
        kind: "dungeon",
      }),
    );
  });

  it("preserves both player-facing and GM-facing heist sections when saving", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    await svc.saveDraft({
      draft: draft({
        sourceGeneratorId: "heist",
        entityType: "event",
        summary: "Rescue Nessa and leave the payroll office with her.",
        content: "### The Score\nGet Nessa clear of the payroll office.",
        lore: "### GM Quick Reference\n- **Objective**: Escape with Nessa.",
        labels: ["heist", "event"],
      }),
      createRelationship: false,
    });

    expect(vault.createEntity).toHaveBeenCalledWith(
      "event",
      "Kaeldar",
      expect.objectContaining({
        content: "Rescue Nessa and leave the payroll office with her.",
        lore: "### The Score\nGet Nessa clear of the payroll office.\n\n### GM Quick Reference\n- **Objective**: Escape with Nessa.",
      }),
    );
  });

  it("does not merge rich content into lore for ordinary entity drafts", () => {
    expect(
      composeDraftVaultFields(
        draft({
          content: "Public presentation",
          lore: "Private notes",
        }),
      ),
    ).toEqual({
      content: "A guard.",
      lore: "Private notes",
    });
  });

  it("creates a relationship only after entity creation when requested", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const result = await svc.saveDraft({
      draft: draft({ sourceEntityId: "src-1", relationshipLabel: "knows" }),
      createRelationship: true,
    });
    expect(result.relationshipCreated).toBe(true);
    // Linked outbound from the new entity to its source.
    expect(vault.addConnection).toHaveBeenCalledWith(
      "entity-1",
      "src-1",
      "knows",
    );
  });

  it("blocks save with a user-readable error when the campaign is read-only", async () => {
    const vault = gateway({ canWrite: () => false });
    const svc = new CampaignGeneratorService({ vault });
    await expect(
      svc.saveDraft({ draft: draft(), createRelationship: false }),
    ).rejects.toThrow(DraftSaveError);
    expect(vault.createEntity).not.toHaveBeenCalled();
  });

  it("blocks save when no campaign/vault is available", async () => {
    const svc = new CampaignGeneratorService();
    await expect(
      svc.saveDraft({ draft: draft(), createRelationship: false }),
    ).rejects.toThrow(/no campaign/i);
  });

  it("requires a title and entity type before saving", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    await expect(
      svc.saveDraft({ draft: draft({ title: "" }), createRelationship: false }),
    ).rejects.toThrow(/title/i);
    await expect(
      svc.saveDraft({
        draft: draft({ entityType: "" }),
        createRelationship: false,
      }),
    ).rejects.toThrow(/entity type/i);
  });

  it("creates an entity passing labels array correctly", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    await svc.saveDraft({
      draft: draft({ labels: ["Human", "Guard"] }),
      createRelationship: false,
    });
    expect(vault.createEntity).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ labels: ["Human", "Guard"] }),
    );
  });

  it("preserves the draft (throws without side effects) when persistence fails", async () => {
    const vault = gateway({
      createEntity: vi.fn(async () => {
        throw new Error("disk full");
      }),
    });
    const svc = new CampaignGeneratorService({ vault });
    const d = draft();
    await expect(
      svc.saveDraft({ draft: d, createRelationship: false }),
    ).rejects.toThrow();
    expect(vault.addConnection).not.toHaveBeenCalled();
    // Draft object is untouched and remains available for retry.
    expect(d.title).toBe("Kaeldar");
  });
});

// T040: theme defaults are applied but user options override them
describe("theme defaults (US3)", () => {
  it("applies theme defaults to generation request", async () => {
    const svc = new CampaignGeneratorService();
    const d = await svc.generateDraft(run("npc", { themeId: "fantasy" }));
    expect(d.sourceGeneratorId).toBe("npc");
  });

  it("user-provided options override theme defaults", async () => {
    const svc = new CampaignGeneratorService();
    const d = await svc.generateDraft(
      run("npc", { themeId: "horror", options: { classLabel: "Hero" } }),
    );
    expect(d.sourceGeneratorId).toBe("npc");
  });

  it("unknown theme id falls back gracefully", async () => {
    const svc = new CampaignGeneratorService();
    const d = await svc.generateDraft(run("npc", { themeId: "gothic" }));
    expect(d.sourceGeneratorId).toBe("npc");
  });
});

// T032: AI policy — forced non-AI generation and context minimization
describe("AI policy (US2)", () => {
  it("generates a draft with useAI false without calling any vault method", async () => {
    const vault = gateway();
    const svc = new CampaignGeneratorService({ vault });
    const d = await svc.generateDraft(run("npc", { useAI: false }));
    expect(d.title.length).toBeGreaterThan(0);
    expect(vault.createEntity).not.toHaveBeenCalled();
    expect(vault.addConnection).not.toHaveBeenCalled();
  });

  it("respects useAI false for all supported generators", async () => {
    const svc = new CampaignGeneratorService();
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      const d = await svc.generateDraft(run(id, { useAI: false }));
      expect(d.sourceGeneratorId).toBe(id);
    }
  });

  it("draft generation does not read or write vault state", async () => {
    const vault = gateway({ canWrite: vi.fn(() => true) });
    const svc = new CampaignGeneratorService({ vault });
    await svc.generateDraft(run("faction", { useAI: false }));
    expect(vault.canWrite).not.toHaveBeenCalled();
    expect(vault.createEntity).not.toHaveBeenCalled();
    expect(vault.addConnection).not.toHaveBeenCalled();
  });

  it("uses AI gateway when useAI is true and policy allows", async () => {
    const aiGateway = {
      complete: vi.fn(async () => ({
        text: JSON.stringify({
          title: "Zara the Witch",
          summary: "A powerful sorceress.",
          lore: "## History\nShe was born...",
          labels: ["Witch", "Human"],
        }),
        usedInteraction: true,
        interactionId: "interaction-1",
      })),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });
    const d = await svc.generateDraft(run("npc", { useAI: true }));
    expect(aiGateway.complete).toHaveBeenCalledTimes(1);
    expect(d.title).toBe("Zara the Witch");
    expect(d.labels).toContain("Witch");
  });

  it("preserves valid AI-generated observances in campaign drafts", async () => {
    const observances = [
      {
        name: "Lantern Tide",
        type: "Memorial",
        when: "The first calm night after the autumn equinox",
        observers: "Harbour families",
        traditions: "Carry covered lanterns to the quay",
        tension: "A new ledger disputes the official account.",
      },
    ];
    const aiGateway = {
      complete: vi.fn(async () =>
        JSON.stringify({
          title: "Lantern Tide",
          summary: "A harbour remembrance.",
          lore: "The rope crews kept the gate open.",
          labels: ["observance"],
          observances,
        }),
      ),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(run("holiday", { useAI: true }));

    expect(generated.observances).toEqual(observances);
  });

  it("normalizes structured holiday AI output before creating a campaign draft", async () => {
    const aiGateway = {
      complete: vi.fn(async () =>
        JSON.stringify({
          title: "The First Spill of Neshur",
          summary: "A spring water-opening festival.",
          content: {
            overview: "A festival shaped by shared cisterns and terrace labor.",
            expandedObservance: {
              name: "The First Spill",
              type: "Seasonal civic festival",
              traditions: [
                "Open the measured sluice.",
                "Record repair pledges.",
              ],
            },
          },
          lore: { setting: "Neshur depends on shared meltwater." },
          observances: [
            {
              name: "The First Spill",
              type: "Seasonal civic festival",
              when: "The first reliable thaw",
              observers: ["Channel crews", "Terrace farmers"],
              traditions: [
                "Open the measured sluice.",
                "Record repair pledges.",
              ],
              tension: "A lower channel is leaking.",
              taboos: ["Do not take water before the measure."],
            },
          ],
        }),
      ),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(run("holiday", { useAI: true }));

    expect(generated.title).toBe("The First Spill of Neshur");
    expect(generated.content).toContain("shared cisterns and terrace labor");
    expect(generated.content).toContain("## Calendar overview");
    expect(generated.content).toContain("### The First Spill");
    expect(generated.content).toContain("#### Traditions");
    expect(generated.content).toContain("- Open the measured sluice.");
    expect(generated.lore).toContain("Neshur depends on shared meltwater.");
    expect(generated.observances?.[0]?.observers).toBe(
      "Channel crews; Terrace farmers",
    );
    expect(generated.observances?.[0]?.traditions).toContain(
      "Record repair pledges.",
    );
  });

  it("drops malformed AI observances instead of trusting their shape", async () => {
    const aiGateway = {
      complete: vi.fn(async () =>
        JSON.stringify({
          title: "Lantern Tide",
          summary: "A harbour remembrance.",
          lore: "The rope crews kept the gate open.",
          labels: ["observance"],
          observances: [{ name: "Incomplete entry", tension: 42 }],
        }),
      ),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(run("holiday", { useAI: true }));

    expect(generated.observances).toBeUndefined();
  });

  it("parses the internal dungeon generator's AI-specific response shape", async () => {
    const aiGateway = {
      complete: vi.fn(async () =>
        JSON.stringify({
          title: "The Bellfound Depths",
          summary:
            "A drowned signal foundry contested by oath-bound salvagers.",
          throughline:
            "Rebel smiths built the foundry, a ritual flood ruined it, and rival salvagers now fight over its living bells.",
          history:
            "Rebel smiths cast warning bells here until a failed silencing rite flooded the lower works.",
          currentState:
            "The upper galleries remain occupied while black water rises through the furnaces.",
          signatureFeature:
            "A suspended bronze bell rings when anyone speaks a lie.",
          factions: [
            {
              name: "The Rivet Oath",
              identity: "Oath-bound smiths guarding the bells they cast.",
              virtue: "Patient",
              vice: "Possessive",
              goal: "Recover the drowned bell-forge before the water claims it.",
              drive: "Recovery",
              obstacle: "the flooded casting floor",
              origin:
                "Descendants of the rebel smiths who first cast the bells.",
              belief: "They believe the bells must never leave the foundry.",
              territorySectorIds: ["sector-1"],
              strength:
                "Total command of the only dry route through the works.",
              leader: {
                name: "Hask Rivet",
                description:
                  "the last smith who remembers the original casting rite",
              },
              notable: {
                name: "Coen Bellwright",
                description: "keeps the bell ledger no one else can read",
              },
              relationship:
                "They need the Siltbound's diving engine to reach the lower works before the flood wins.",
            },
            {
              name: "The Siltbound",
              identity:
                "Salvagers who broke in through the flooded lower works.",
              virtue: "Resourceful",
              vice: "Vindictive",
              goal: "Escape with the bell-key before the tide rises again.",
              drive: "Escape",
              obstacle: "their broken diving engine",
              origin:
                "Salvagers who came for scrap and got trapped by the flood.",
              belief:
                "They believe the Rivet Oath is hoarding the only way out.",
              territorySectorIds: ["sector-2"],
              strength: "Detailed knowledge of the flooded lower passages.",
              leader: {
                name: "Marrow Vex",
                description: "the diver who first found the drowned belfry",
              },
              notable: {
                name: "Ilsa Dray",
                description: "the only one who can still repair the engine",
              },
              relationship:
                "They need the Rivet Oath's bell-key to silence the alarm before they can leave.",
            },
          ],
          factionSituation:
            "The Rivet Oath needs the Siltbound engine, while the Siltbound need the Oath's bell-key.",
          sectors: [
            {
              name: "The Riveted Mouth",
              description:
                "Flood doors shudder around a gallery of cracked warning bells.",
              stockType: "Lore",
              stockDetail:
                "Strike marks identify which bell opened each floodgate.",
            },
            {
              name: "The Drowned Belfry",
              description:
                "A tilted casting hall descends beneath oil-black water.",
              stockType: "Trap",
              stockDetail:
                "Speaking above a whisper releases a suspended clapper.",
            },
          ],
          secret:
            "The bells are a lock keeping the river beneath the foundry asleep.",
          hazards: ["Sudden floodgate releases", "Falling bronze moulds"],
          treasures: ["The bell-key", "A case of rebel maker's marks"],
          hooks: [
            "Recover a bell that rings with a missing heir's voice.",
            "Stop both factions from sounding the river alarm.",
          ],
        }),
      ),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        options: {
          purpose: "Forge for a Great Weapon",
          currentState: "Active Monster Lair",
          scale: "Small Lair (2 Sectors)",
          staged: false,
        },
      }),
    );

    // The coherence/repair pass now always runs once after a valid first
    // pass, since hard validation alone doesn't catch semantic issues.
    expect(aiGateway.complete).toHaveBeenCalledTimes(2);
    expect(aiGateway.complete.mock.calls[0][1]).toContain(
      "TTRPG dungeon designer",
    );
    expect(aiGateway.complete.mock.calls[1][1]).toContain(
      "proofreading and repairing",
    );
    expect(generated.title).toBe("The Bellfound Depths");
    expect(generated.content).toContain("The Riveted Mouth");
    expect(generated.lore).toContain("The bells are a lock");
  });

  it("runs council-vote as four turns on one chat session (foundation, repair, paths, paths-repair) and merges the repaired outputs", async () => {
    const foundationJson = JSON.stringify({
      title: "The Salt Road Levy",
      summary: "A five-seat council must approve emergency funding.",
      lore: testCouncilFoundationLore(" (unrepaired)"),
      labels: ["council-vote", "political-intrigue"],
      connections: [],
    });
    const repairedJson = JSON.stringify({
      title: "The Salt Road Levy",
      summary: "A five-seat council must approve emergency funding.",
      lore: testCouncilFoundationLore(),
      labels: ["council-vote", "political-intrigue"],
      connections: [],
    });
    const pathsJson = JSON.stringify({
      possiblePaths: testCouncilPaths(" (unrepaired)"),
      followUpHooks: "## Follow-Up Hooks\nthey remember (unrepaired)",
    });
    const pathsRepairedJson = JSON.stringify({
      possiblePaths: testCouncilPaths(),
      followUpHooks: "## Follow-Up Hooks\nthey remember",
    });

    const send = vi
      .fn()
      .mockResolvedValueOnce(foundationJson)
      .mockResolvedValueOnce(repairedJson)
      .mockResolvedValueOnce(pathsJson)
      .mockResolvedValueOnce(pathsRepairedJson);
    const startChat = vi.fn(async () => ({ send }));
    const aiGateway = { complete: vi.fn(), startChat };

    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("council-vote", {
        useAI: true,
        options: { councilSize: "7" },
      }),
    );

    expect(startChat).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls[0][0]).toContain("This is step one of two");
    expect(send.mock.calls[1][0]).toContain(
      "proofread and repair the scenario you just wrote above",
    );
    expect(send.mock.calls[2][0]).toContain(
      "Treat everything already established there",
    );
    expect(send.mock.calls[3][0]).toContain(
      'proofread and repair the "Possible Paths" and "Follow-Up Hooks" you just wrote above',
    );
    expect(aiGateway.complete).not.toHaveBeenCalled();
    expect(generated.title).toBe("The Salt Road Levy");
    // Uses the REPAIRED foundation lore and REPAIRED paths, not the
    // unrepaired first-pass versions.
    expect(generated.lore).toBe(
      `${testCouncilFoundationLore()}\n\n${testCouncilPaths()}\n\n## Follow-Up Hooks\nthey remember`,
    );
    expect(generated.labels).toContain("council-vote");
  });

  it("keeps the unrepaired foundation and unrepaired paths when their repair turns return an unusable shape", async () => {
    const foundationJson = JSON.stringify({
      title: "The Salt Road Levy",
      summary: "A five-seat council must approve emergency funding.",
      lore: testCouncilFoundationLore(),
      labels: ["council-vote"],
      connections: [],
    });
    const pathsJson = JSON.stringify({
      possiblePaths: testCouncilPaths(),
      followUpHooks: "## Follow-Up Hooks\ny",
    });

    const send = vi
      .fn()
      .mockResolvedValueOnce(foundationJson)
      .mockResolvedValueOnce(JSON.stringify({ foo: "bar" }))
      .mockResolvedValueOnce(pathsJson)
      .mockResolvedValueOnce(JSON.stringify({ foo: "bar" }));
    const startChat = vi.fn(async () => ({ send }));
    const aiGateway = { complete: vi.fn(), startChat };

    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("council-vote", { useAI: true, options: { councilSize: "7" } }),
    );

    expect(send).toHaveBeenCalledTimes(4);
    expect(generated.title).toBe("The Salt Road Levy");
    expect(generated.lore).toContain("### Voting Procedure");
    expect(generated.lore).toContain("## Follow-Up Hooks\ny");
  });

  it("keeps the unrepaired paths when the paths-repair reply is missing one required field", async () => {
    const foundationJson = JSON.stringify({
      title: "The Salt Road Levy",
      summary: "A five-seat council must approve emergency funding.",
      lore: testCouncilFoundationLore(),
      labels: ["council-vote"],
      connections: [],
    });
    const pathsJson = JSON.stringify({
      possiblePaths: testCouncilPaths(),
      followUpHooks: "## Follow-Up Hooks\ny",
    });
    // Only possiblePaths present — a real defect this catches: an isUsable
    // check using || instead of && would accept this and silently drop the
    // original followUpHooks.
    const partialPathsRepair = JSON.stringify({
      possiblePaths: "## Possible Paths\nz",
    });

    const send = vi
      .fn()
      .mockResolvedValueOnce(foundationJson)
      .mockResolvedValueOnce(foundationJson)
      .mockResolvedValueOnce(pathsJson)
      .mockResolvedValueOnce(partialPathsRepair);
    const startChat = vi.fn(async () => ({ send }));
    const aiGateway = { complete: vi.fn(), startChat };

    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("council-vote", { useAI: true, options: { councilSize: "7" } }),
    );

    // The partial repair must be rejected wholesale, keeping BOTH original
    // fields — not just possiblePaths with followUpHooks blanked out.
    expect(generated.lore).toContain("## Follow-Up Hooks\ny");
    expect(generated.lore).not.toContain("## Possible Paths\nz");
  });

  it("falls back to local council-vote generation when the gateway has no startChat", async () => {
    const aiGateway = { complete: vi.fn() };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("council-vote", { useAI: true, options: { councilSize: "3" } }),
    );

    expect(aiGateway.complete).not.toHaveBeenCalled();
    expect(generated.lore).toContain("## Council Members");
  });

  it("falls back to local council-vote generation when the foundation pass returns an unusable shape", async () => {
    const send = vi.fn().mockResolvedValueOnce(JSON.stringify({ foo: "bar" }));
    const startChat = vi.fn(async () => ({ send }));
    const aiGateway = { complete: vi.fn(), startChat };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });

    const generated = await svc.generateDraft(
      run("council-vote", { useAI: true, options: { councilSize: "3" } }),
    );

    // Only the foundation turn should have been attempted before bailing.
    expect(send).toHaveBeenCalledTimes(1);
    expect(generated.lore).toContain("## Council Members");
  });

  it("does not commit a rejected dungeon interaction replaced by a stateless retry", async () => {
    const corrected = {
      title: "The Corrected Depths",
      summary: "A corrected two-sector delve.",
      throughline:
        "A sealed forge failed and two rivals now contest its heart.",
      history: "The forge was sealed after its central bell cracked.",
      currentState: "Two rival crews occupy separate galleries.",
      signatureFeature: "A cracked bell vibrates above every doorway.",
      factionSituation: "Each crew needs the mechanism held by the other.",
      factions: [
        {
          name: "The Rivet Oath",
          virtue: "Patient",
          vice: "Possessive",
          goal: "Recovery",
          obstacle: "the flooded floor",
        },
        {
          name: "The Siltbound",
          virtue: "Resourceful",
          vice: "Vindictive",
          goal: "Escape",
          obstacle: "their broken engine",
        },
      ],
      sectors: [
        {
          name: "The Riveted Mouth",
          description: "Cracked doors guard the upper works.",
          stockType: "Lore",
          stockDetail: "Maker marks reveal the original lock sequence.",
        },
        {
          name: "The Drowned Belfry",
          description: "Black water fills the lower casting hall.",
          stockType: "Trap",
          stockDetail: "Loud speech releases a suspended clapper.",
        },
      ],
      secret: "The central bell restrains the river below.",
      hazards: ["Floodgate releases", "Falling bronze moulds"],
      treasures: ["The bell-key", "Rebel maker marks"],
      hooks: ["Recover the bell-key.", "Prevent the final flood."],
    };
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce({
        text: JSON.stringify({ title: "Rejected Fragment" }),
        usedInteraction: true,
        interactionId: "interaction-rejected",
      })
      .mockResolvedValueOnce(JSON.stringify(corrected));
    const onInteractionResult = vi.fn();
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onInteractionResult,
    });

    const generated = await service.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        options: { scale: "Small Lair (2 Sectors)", staged: false },
        interaction: {
          input: "Generate the next delve.",
          previousInteractionId: "interaction-previous",
          store: true,
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(generated.title).toBe("The Corrected Depths");
    expect(typeof generated.summary).toBe("string");
    expect(onInteractionResult).not.toHaveBeenCalled();
  });

  it("sends a targeted proofread pass, not a full regenerate, for an accepted response with lingering gaps", async () => {
    // Structurally sound (right sector/faction count, distinct names/drives/
    // goals), but each faction is missing several mandatory fields — a
    // content gap, not a rejection. That should trigger the repair prompt,
    // not the original "write a new dungeon" prompt again.
    const sectors = [
      {
        name: "The Riveted Mouth",
        description: "Flood doors shudder around a gallery of cracked bells.",
        stockType: "Lore",
        stockDetail: "Strike marks identify which bell opened each floodgate.",
      },
      {
        name: "The Drowned Belfry",
        description: "A tilted casting hall descends beneath black water.",
        stockType: "Trap",
        stockDetail: "Speaking above a whisper releases a suspended clapper.",
      },
    ];
    const sparseFactions = [
      {
        name: "The Rivet Oath",
        virtue: "Patient",
        vice: "Possessive",
        goal: "Recover the drowned bell-forge.",
        drive: "Recovery",
        obstacle: "the flooded casting floor",
      },
      {
        name: "The Siltbound",
        virtue: "Resourceful",
        vice: "Vindictive",
        goal: "Escape before the tide rises again.",
        drive: "Escape",
        obstacle: "their broken diving engine",
      },
    ];
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce(
        JSON.stringify({
          title: "The Bellfound Depths",
          summary: "A drowned signal foundry contested by rival salvagers.",
          throughline: "Rebel smiths built it; a flood ruined it.",
          history: "Rebel smiths cast warning bells here.",
          currentState: "Rival crews occupy separate galleries.",
          signatureFeature: "A suspended bronze bell rings when anyone lies.",
          sectors,
          factionSituation: "Each crew needs what the other holds.",
          factions: sparseFactions,
          secret: "The bells keep the river beneath the foundry asleep.",
          hazards: ["Sudden floodgate releases"],
          treasures: ["The bell-key"],
          hooks: ["Recover a bell that rings with a missing heir's voice."],
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          title: "The Bellfound Depths",
          summary: "A drowned signal foundry contested by rival salvagers.",
          throughline: "Rebel smiths built it; a flood ruined it.",
          history: "Rebel smiths cast warning bells here.",
          currentState: "Rival crews occupy separate galleries.",
          signatureFeature: "A suspended bronze bell rings when anyone lies.",
          sectors,
          factionSituation: "Each crew needs what the other holds.",
          factions: sparseFactions.map((f, i) => ({
            ...f,
            identity: "A crew of rival salvagers.",
            origin: "Salvagers drawn in after the flood.",
            belief: "They believe the other crew is stalling.",
            territorySectorIds: [`sector-${i + 1}`],
            strength: "Detailed knowledge of the flooded lower works.",
            leader: {
              name: "Hask Rivet",
              description: "the last smith who remembers the rite",
            },
            notable: {
              name: "Ilsa Dray",
              description: "the only one who can repair the engine",
            },
            relationship:
              "Watching the other crew for a sign they're about to break.",
          })),
          secret: "The bells keep the river beneath the foundry asleep.",
          hazards: ["Sudden floodgate releases"],
          treasures: ["The bell-key"],
          hooks: ["Recover a bell that rings with a missing heir's voice."],
        }),
      );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        options: { scale: "Small Lair (2 Sectors)", staged: false },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    // The second call must be the proofread/repair prompt, not the original
    // "write an original dungeon" prompt sent again.
    expect(complete.mock.calls[1][1]).toContain("proofreading and repairing");
    expect(complete.mock.calls[1][0]).toContain("Previous output to repair");
    expect(generated.title).toBe("The Bellfound Depths");
    expect(generated.content).toContain("Hask Rivet");
  });

  it("passes interaction request through to the AI gateway when present", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => ({
      text: JSON.stringify({
        title: "Threaded",
        summary: "s",
        lore: "l",
        labels: [],
      }),
      usedInteraction: true,
      interactionId: "interaction-2",
    }));
    const onInteractionResult = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onInteractionResult,
    });
    await svc.generateDraft(
      run("npc", {
        useAI: true,
        vaultContext: ctx(["Vane"]),
        interaction: {
          input: "delta context plus request",
          previousInteractionId: "interaction-1",
          store: true,
        },
      }),
    );
    expect(onInteractionResult).toHaveBeenCalledWith(
      expect.objectContaining({ interactionId: "interaction-2" }),
    );
    expect(complete).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({
        interaction: expect.objectContaining({
          input: expect.stringContaining("Return ONLY a JSON object"),
          previousInteractionId: "interaction-1",
          replayPrompt: expect.stringContaining(
            "do NOT title it any of these names",
          ),
        }),
      }),
    );
    const interaction = complete.mock.calls[0][2]?.interaction;
    expect(interaction?.input).toContain("delta context plus request");
    expect(interaction?.input).not.toContain(
      "do NOT title it any of these names",
    );
  });

  it("reports prompt metrics for stateless and interaction-backed AI generations", async () => {
    const metrics = vi.fn();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => ({
      text: JSON.stringify({
        title: "Threaded",
        summary: "s",
        lore: "l",
        labels: [],
      }),
      usedInteraction: true,
      interactionId: "interaction-2",
    }));
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onPromptMetrics: metrics,
    });

    await svc.generateDraft(
      run("npc", {
        useAI: true,
        vaultContext: ctx(["Vane"]),
        interaction: {
          input:
            "[GENERATOR VAULT CONTEXT]\nDelta only\n\n[GENERATOR REQUEST]\n",
          previousInteractionId: "interaction-1",
          store: true,
        },
      }),
    );

    expect(metrics).toHaveBeenCalledWith(
      expect.objectContaining({
        generatorId: "npc",
        usedInteraction: true,
        replayed: false,
      }),
    );
    const interactionMetrics = metrics.mock.calls[0][0];
    expect(interactionMetrics.fullPromptChars).toBeGreaterThan(
      interactionMetrics.sentPromptChars,
    );
    expect(interactionMetrics.savedPromptChars).toBeGreaterThan(0);
    expect(interactionMetrics.estimatedSavedTokens).toBeGreaterThan(0);

    metrics.mockClear();
    complete.mockResolvedValueOnce(
      JSON.stringify({
        title: "Stateless",
        summary: "s",
        lore: "l",
        labels: [],
      }),
    );

    await svc.generateDraft(run("npc", { useAI: true, vaultContext: ctx([]) }));

    expect(metrics).toHaveBeenCalledWith(
      expect.objectContaining({
        generatorId: "npc",
        usedInteraction: false,
        replayed: false,
        savedPromptChars: 0,
        estimatedSavedTokens: 0,
      }),
    );
  });

  it("compares representative flow prompt size with interactions against stateless calls", async () => {
    const flow: Array<GeneratorRunRequest["generatorId"]> = [
      "faction",
      "npc",
      "npc",
      "npc",
      "npc",
      "magic-item",
      "settlement",
      "settlement",
      "settlement",
      "settlement",
      "faction",
    ];
    const context = richCtx();
    const statelessMetrics: Array<{
      fullPromptChars: number;
      sentPromptChars: number;
    }> = [];
    const interactionMetrics: Array<{
      fullPromptChars: number;
      sentPromptChars: number;
      savedPromptChars: number;
    }> = [];

    const stateless = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: vi.fn(async (_prompt, _system, options) => {
          expect(options?.interaction).toBeUndefined();
          return aiJson(`Stateless ${statelessMetrics.length}`);
        }),
      },
      onPromptMetrics: (metrics) => statelessMetrics.push(metrics),
    });

    for (const generatorId of flow) {
      await stateless.generateDraft(
        run(generatorId, { useAI: true, vaultContext: context }),
      );
    }

    const session = new GeneratorSession();
    const interactive = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: vi.fn(async (_prompt, _system, options) => {
          expect(options?.interaction).toBeDefined();
          return {
            text: aiJson(`Interactive ${interactionMetrics.length}`),
            usedInteraction: true,
            interactionId: `interaction-${interactionMetrics.length}`,
          };
        }),
      },
      onInteractionResult: (result) => {
        if (result.interactionId) {
          session.commitTurn(
            result.interactionId,
            buildGeneratorLoreEntries(context),
          );
        }
      },
      onPromptMetrics: (metrics) => interactionMetrics.push(metrics),
    });

    for (const generatorId of flow) {
      const turn = session.prepareTurn({
        instruction: `Generate ${generatorId}.`,
        loreEntries: buildGeneratorLoreEntries(context),
      });
      const draft = await interactive.generateDraft(
        run(generatorId, {
          useAI: true,
          instructions: `Generate ${generatorId}.`,
          vaultContext: context,
          interaction: {
            input: turn.input,
            previousInteractionId: turn.previousInteractionId,
            store: true,
          },
        }),
      );
      session.commitAcceptedEntity(draftToAcceptedEntity(draft.title, draft));
    }

    const statelessSent = statelessMetrics.reduce(
      (total, metrics) => total + metrics.sentPromptChars,
      0,
    );
    const interactionSent = interactionMetrics.reduce(
      (total, metrics) => total + metrics.sentPromptChars,
      0,
    );

    expect(statelessMetrics).toHaveLength(flow.length);
    expect(interactionMetrics).toHaveLength(flow.length);
    expect(interactionMetrics[0].savedPromptChars).toBe(0);
    expect(interactionMetrics[1].savedPromptChars).toBeGreaterThan(0);
    expect(interactionSent).toBeLessThan(statelessSent);
  });

  it("falls back to local generation when AI gateway throws", async () => {
    const aiGateway = {
      complete: vi.fn(async () => {
        throw new Error("network error");
      }),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });
    const d = await svc.generateDraft(run("npc", { useAI: true }));
    expect(d.title.length).toBeGreaterThan(0);
    expect(d.sourceGeneratorId).toBe("npc");
  });

  it("falls back to local generation when AI returns invalid JSON", async () => {
    const aiGateway = {
      complete: vi.fn(async () => "not valid json at all"),
    };
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway,
    });
    const d = await svc.generateDraft(run("faction", { useAI: true }));
    expect(d.sourceGeneratorId).toBe("faction");
  });

  it("accepts a structurally valid, rich language result on the first AI call", async () => {
    const complete = vi.fn(async () => languageAiJson());
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(generated.languageProfileVersion).toBe(1);
    expect(generated.languageProfile?.culture?.speakers).toBe("River traders");
  });

  it("keeps language generation stateless instead of revising the previous interaction", async () => {
    const complete = vi.fn(async () =>
      languageAiJson((value) => {
        value.profile.inputs.role = "Imperial Standard";
        value.profile.register.role = "Imperial Standard";
        value.summary = "A formal language used as the Imperial Standard.";
      }),
    );
    const onInteractionResult = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onInteractionResult,
    });

    await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Imperial Standard",
          structure: "Compound Words",
        },
        interaction: {
          input: "Generate another language.",
          previousInteractionId: "previous-language-response",
          store: true,
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).toContain(
      "- Language Role: Imperial Standard",
    );
    expect(complete.mock.calls[0][2]).toEqual({
      generationConfig: {
        temperature: 0.35,
        topP: 0.8,
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
      },
    });
    expect(onInteractionResult).not.toHaveBeenCalled();
  });

  it("makes one targeted language repair after an AI quality failure", async () => {
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce(
        languageAiJson((value) => {
          value.profile.naming.examples = value.profile.naming.examples.slice(
            0,
            2,
          );
        }),
      )
      .mockResolvedValueOnce(languageAiJson());
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0]).toContain(
      "Include at least 4 example names.",
    );
    expect(complete.mock.calls[1][0]).toContain("Previous response:");
    expect(complete.mock.calls[1][0]).toContain(
      "Preserve the existing title and summary exactly",
    );
    expect(complete.mock.calls[1][0]).toContain(
      "Make the smallest possible correction",
    );
    expect(complete.mock.calls[1][0]).toContain(
      "Original resolved request (schema omitted):",
    );
    expect(complete.mock.calls[1][0]).not.toContain(
      "Return a valid JSON object matching this structure exactly",
    );
    expect(generated.languageProfileVersion).toBe(1);
  });

  it("keeps a parseable AI language when advisory issues remain after repair", async () => {
    const advisoryOnly = languageAiJson((value) => {
      value.profile.phonology.syllablePatterns = ["CV"];
    });
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValue(advisoryOnly);
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0]).toContain(
      "outside the declared sound inventory",
    );
    expect(generated.title).toBe(JSON.parse(advisoryOnly).title);
  });

  it("sends internal consistency failures through targeted repair", async () => {
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce(
        languageAiJson((value) => {
          value.profile.grammar.examples[0].components[0].pronunciation =
            "changed";
        }),
      )
      .mockResolvedValueOnce(languageAiJson());
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0]).toContain("changes pronunciation");
    expect(generated.languageProfileVersion).toBe(1);
  });

  it("accepts an advisory-only first repair without consuming another call", async () => {
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce(
        languageAiJson((value) => {
          value.profile.naming.examples = value.profile.naming.examples.slice(
            0,
            2,
          );
        }),
      )
      .mockResolvedValueOnce(
        languageAiJson((value) => {
          value.profile.grammar.examples = value.profile.grammar.examples.slice(
            0,
            1,
          );
        }),
      )
      .mockResolvedValueOnce(languageAiJson());
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0]).toContain("Repair the following");
    expect(complete.mock.calls[1][2]).toEqual({
      generationConfig: {
        temperature: 0.35,
        topP: 0.8,
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
      },
    });
    expect(generated.languageProfileVersion).toBe(1);
  });

  it("keeps the second targeted repair when the first repair call fails", async () => {
    const complete = vi
      .fn<AIGeneratorGateway["complete"]>()
      .mockResolvedValueOnce("{}")
      .mockRejectedValueOnce(new Error("repair unavailable"))
      .mockResolvedValueOnce(languageAiJson());
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("language", {
        useAI: true,
        options: {
          genre: "Classic Fantasy",
          tone: "Lyrical & Vowel-rich",
          role: "Common Speech",
          structure: "Compound Words",
        },
      }),
    );

    expect(complete).toHaveBeenCalledTimes(3);
    expect(generated.languageProfileVersion).toBe(1);
  });

  it("uses the validated local profile after the fixed three-call AI budget", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "{}");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(run("language", { useAI: true }));

    expect(complete).toHaveBeenCalledTimes(3);
    expect(generated.languageProfileVersion).toBe(1);
    expect(generated.languageProfile?.lexicon).toHaveLength(10);
  });

  it("retries AI generation when it returns a banned name, then accepts a clean one", async () => {
    const complete = vi
      .fn()
      .mockResolvedValueOnce(aiJson("Vane-Smithe"))
      .mockResolvedValueOnce(aiJson("Aric Dawnward"));
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    const d = await svc.generateDraft(
      run("npc", { useAI: true, vaultContext: ctx(["Vane"]) }),
    );
    expect(complete).toHaveBeenCalledTimes(2);
    expect(d.title).toBe("Aric Dawnward");
  });

  it("does not retry just because a name resembles an overused pattern", async () => {
    const complete = vi.fn(async () => aiJson("Kaelmoor"));
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    const vaultContext = {
      ...ctx([])!,
      existingTitles: ["Kaelthorn", "Kaelwyn", "Kaelorin"],
    };
    const d = await svc.generateDraft(
      run("npc", { useAI: true, vaultContext }),
    );
    expect(complete).toHaveBeenCalledTimes(1);
    expect(d.title).toBe("Kaelmoor");
  });

  describe("name pre-pass", () => {
    const nameCtx = () => ({
      ...ctx([])!,
      targetEntityType: "character",
      existingTitles: ["Mira", "Tolbert"],
      nameExamples: ["Mira", "Tolbert", "Zhao Lin", "Okonkwo"],
    });
    const isNameCall = (prompt: string) => prompt.includes('{"names"');

    it("asks for names first, then puts the chosen one in the main prompt", async () => {
      const complete = vi.fn(async (prompt: string) =>
        isNameCall(prompt)
          ? JSON.stringify({ names: ["Yusra Odell", "Kellan Voss-Ryn"] })
          : aiJson("Yusra Odell"),
      );
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
      });
      const d = await svc.generateDraft(
        run("npc", { useAI: true, vaultContext: nameCtx() }),
      );
      expect(complete).toHaveBeenCalledTimes(2);
      const mainPrompt = complete.mock.calls[1][0];
      expect(isNameCall(mainPrompt)).toBe(false);
      expect(mainPrompt).toMatch(
        /Use "(Yusra Odell|Kellan Voss-Ryn)" as this entity's name/,
      );
      expect(d.title).toBe("Yusra Odell");
    });

    it("carries on with a normal generation when the name call fails", async () => {
      const complete = vi.fn(async (prompt: string) => {
        if (isNameCall(prompt)) throw new Error("boom");
        return aiJson("Aric Dawnward");
      });
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
      });
      const d = await svc.generateDraft(
        run("npc", { useAI: true, vaultContext: nameCtx() }),
      );
      expect(d.title).toBe("Aric Dawnward");
      expect(complete.mock.calls.at(-1)![0]).not.toContain(
        "as this entity's name",
      );
    });

    it("skips the name call for descriptive generators and thin vaults", async () => {
      const complete = vi.fn(async () => aiJson("A Rumour"));
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
      });
      await svc.generateDraft(
        run("rumour", { useAI: true, vaultContext: nameCtx() }),
      );
      await svc.generateDraft(
        run("npc", { useAI: true, vaultContext: ctx([]) }),
      );
      expect(complete).toHaveBeenCalledTimes(2);
      for (const call of complete.mock.calls) {
        expect(call[0]).not.toContain('{"names"');
      }
    });

    it("never offers a suggestion that is banned or already in the vault", async () => {
      const complete = vi.fn(async (prompt: string) =>
        isNameCall(prompt)
          ? JSON.stringify({ names: ["Mira", "Vane-Smithe"] })
          : aiJson("Aric Dawnward"),
      );
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
      });
      await svc.generateDraft(
        run("npc", {
          useAI: true,
          vaultContext: { ...nameCtx(), bannedNames: ["Vane"] },
        }),
      );
      expect(complete.mock.calls.at(-1)![0]).not.toContain(
        "as this entity's name",
      );
    });

    it("does not start the stream when the user cancels during the name call", async () => {
      const controller = new AbortController();
      const complete = vi.fn(async () => {
        controller.abort();
        return JSON.stringify({ names: ["Yusra Odell"] });
      });
      const completeStream = vi.fn(async function* () {
        yield { type: "complete" as const, text: aiJson("Yusra Odell") };
      });
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete, completeStream },
      });
      const events: Array<{ type: string }> = [];
      for await (const e of svc.generateDraftStream(
        run("npc", { useAI: true, vaultContext: nameCtx() }),
        controller.signal,
      )) {
        events.push(e);
      }
      expect(completeStream).not.toHaveBeenCalled();
      expect(events.some((e) => e.type === "draft")).toBe(false);
    });

    it("also runs ahead of a streamed generation", async () => {
      const complete = vi.fn(async () =>
        JSON.stringify({ names: ["Yusra Odell"] }),
      );
      const prompts: string[] = [];
      const completeStream = vi.fn(async function* (prompt: string) {
        prompts.push(prompt);
        yield {
          type: "complete" as const,
          text: aiJson("Yusra Odell"),
        };
      });
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete, completeStream },
      });
      const events: Array<{ type: string }> = [];
      for await (const e of svc.generateDraftStream(
        run("npc", { useAI: true, vaultContext: nameCtx() }),
      )) {
        events.push(e);
      }
      expect(complete).toHaveBeenCalledTimes(1);
      expect(prompts[0]).toContain('Use "Yusra Odell" as this entity\'s name');
      expect(events.some((e) => e.type === "draft")).toBe(true);
    });
  });

  it("parses and normalises connections from AI output", async () => {
    const complete = vi.fn(async () =>
      JSON.stringify({
        title: "Aric Dawnward",
        summary: "s",
        lore: "l",
        labels: [],
        connections: [
          { targetTitle: "The Salt Concord", relationship: "member of" },
          { targetTitle: "Greywick", relationship: "" }, // empty rel -> "related"
          { relationship: "ally" }, // no targetTitle -> dropped
          "garbage", // wrong shape -> dropped
        ],
      }),
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    const d = await svc.generateDraft(run("npc", { useAI: true }));
    expect(d.connections).toEqual([
      { targetTitle: "The Salt Concord", relationship: "member of" },
      { targetTitle: "Greywick", relationship: "related" },
    ]);
  });

  it("leaves connections undefined when AI omits them", async () => {
    const complete = vi.fn(async () =>
      JSON.stringify({ title: "Solo", summary: "s", lore: "l", labels: [] }),
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    const d = await svc.generateDraft(run("npc", { useAI: true }));
    expect(d.connections).toBeUndefined();
  });

  it("falls back to local generation when AI keeps returning banned names", async () => {
    const complete = vi.fn(async () => aiJson("Vane-Smithe"));
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    const d = await svc.generateDraft(
      run("npc", { useAI: true, vaultContext: ctx(["Vane"]) }),
    );
    expect(complete).toHaveBeenCalledTimes(3);
    expect(d.title.toLowerCase()).not.toContain("vane");
    expect(d.sourceGeneratorId).toBe("npc");
  });

  it("falls back to a complete local dossier when secret-society AI output is only a title and summary", async () => {
    const complete = vi.fn(async () =>
      JSON.stringify({
        title: "The Sterling Remorse Corporation",
        summary: "A thin corporate society result.",
        lore: "",
        labels: ["secret-society"],
      }),
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generated = await svc.generateDraft(
      run("secret-society", { useAI: true }),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(generated.sourceGeneratorId).toBe("secret-society");
    expect(generated.content).toContain("### What they believe");
    expect(generated.lore).toContain("**Leader**");
  });
});

describe("generateDraftStream", () => {
  /**
   * Fake `completeStream` that delivers `json` as a handful of deltas plus a
   * `field` event for `title` — mirroring what the real gateway (which owns
   * the incremental JSON scanner, see ai-generator-gateway.ts) would emit.
   * `generateDraftStream` only re-emits whatever its gateway produces; it
   * doesn't scan JSON itself, so this fake must supply the `field` event
   * for the pass-through assertion below to mean anything.
   */
  function fakeCompleteStream(json: string, title: string) {
    return vi.fn(async function* () {
      yield { type: "started" as const };
      const mid = Math.floor(json.length / 2);
      yield { type: "delta" as const, text: json.slice(0, mid) };
      yield { type: "field" as const, key: "title", value: title };
      yield { type: "delta" as const, text: json.slice(mid) };
      yield { type: "complete" as const, text: json };
    });
  }

  async function collect(
    gen: AsyncGenerator<{ type: string; [k: string]: unknown }>,
  ) {
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    for await (const event of gen) events.push(event);
    return events;
  }

  it("streams only pass two of tome generation and commits its reviewed draft", async () => {
    const content = [
      "### Physical Description & Format",
      "A manuscript in a leather binding.",
      "### Provenance & Transmission",
      "Written by an apprentice.",
      "### Contents & Revelations",
      "The clay vessel must cure in dry air.",
      "### Risks & Costs of Study",
      "Water breaks the containment.",
      "### Adventure Hooks",
      "1. Retrieve the broken clay vessel.",
    ].join("\n\n");
    const lore = [
      "### At the Table Reference",
      "A recoverable ritual.",
      "### Ground Truth for the GM",
      "- **What the Book Claims**: Wash the vessel.",
      "- **The Deception / Flaw**: A copyist altered the rite.",
      "- **The Objective Truth**: Let the clay cure in dry air.",
      "- **Actionable Clue**: The dry clay stain.",
      "### Connected Entities",
      "- **Author / Compiler**: The apprentice.",
      "### Quick Checks & Mechanics",
      "- **The Failure Condition**: Water destroys the ward.",
    ].join("\n\n");
    const first = JSON.stringify({
      title: "First Pass Tome",
      summary: "The initial manuscript.",
      content,
      lore,
      labels: ["tome", "item"],
      connections: [],
    });
    const final = JSON.stringify({
      title: "Edited Tome",
      summary: "A revised manuscript.",
      content,
      lore,
      labels: ["tome", "item"],
      connections: [],
    });
    const complete = vi.fn(async () => first);
    const completeStream = fakeCompleteStream(final, "Edited Tome");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete, completeStream },
    });

    const events = await collect(
      svc.generateDraftStream(run("tome", { useAI: true })),
    );
    expect(complete).toHaveBeenCalledTimes(1);
    expect(completeStream).toHaveBeenCalledTimes(1);
    expect(events[0]).toEqual({ type: "started" });
    expect(events.filter((e) => e.type === "started")).toHaveLength(1);
    expect(
      events.some(
        (e) => e.type === "delta" && String(e.text).includes("Edited Tome"),
      ),
    ).toBe(true);
    expect(
      events.some((e) => e.type === "field" && e.value === "Edited Tome"),
    ).toBe(true);
    const finalEvent = events.at(-1);
    expect(finalEvent?.type).toBe("draft");
    expect((finalEvent?.draft as GeneratedDraft).title).toBe("Edited Tome");
  });

  it("stops the buffered tome editorial pass and suppresses its draft on cancellation", async () => {
    const controller = new AbortController();
    const complete = vi.fn(
      async (
        _prompt: string,
        _instruction: string,
        _options?: { signal?: AbortSignal },
      ) => {
        controller.abort();
        return "invalid JSON";
      },
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const events = await collect(
      svc.generateDraftStream(run("tome", { useAI: true }), controller.signal),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.[2]?.signal).toBe(controller.signal);
    expect(events.some((event) => event.type === "draft")).toBe(false);
  });

  it("stops forwarding streamed editorial events and suppresses the draft after cancellation", async () => {
    const controller = new AbortController();
    const first = JSON.stringify({
      title: "First Pass Tome",
      summary: "An initial manuscript.",
      content: [
        "### Physical Description & Format",
        "A manuscript in a leather binding.",
        "### Provenance & Transmission",
        "Written by an apprentice.",
        "### Contents & Revelations",
        "The clay vessel must cure in dry air.",
        "### Risks & Costs of Study",
        "Water breaks the containment.",
        "### Adventure Hooks",
        "1. Retrieve the broken clay vessel.",
      ].join("\n\n"),
      lore: [
        "### At the Table Reference",
        "A recoverable ritual.",
        "### Ground Truth for the GM",
        "- **What the Book Claims**: Wash the vessel.",
        "- **The Deception / Flaw**: A copyist altered the rite.",
        "- **The Objective Truth**: Let the clay cure in dry air.",
        "- **Actionable Clue**: The dry clay stain.",
        "### Connected Entities",
        "- **Author / Compiler**: The apprentice.",
        "### Quick Checks & Mechanics",
        "- **The Failure Condition**: Water destroys the ward.",
      ].join("\n\n"),
      labels: ["tome", "item"],
      connections: [],
    });
    const complete = vi.fn(async () => first);
    let continueEditorial: (() => void) | undefined;
    const editorialReady = new Promise<void>((resolve) => {
      continueEditorial = resolve;
    });
    let receivedSignal: AbortSignal | undefined;
    const completeStream = vi.fn(async function* (
      _message: string,
      _instruction: string,
      options?: { signal?: AbortSignal },
    ) {
      receivedSignal = options?.signal;
      yield { type: "started" as const };
      yield { type: "delta" as const, text: '{"title":"Edited' };
      await editorialReady;
      yield { type: "field" as const, key: "title", value: "Too Late" };
      yield { type: "complete" as const, text: "{}" };
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete, completeStream },
    });

    const events: Array<{ type: string; [k: string]: unknown }> = [];
    const consuming = (async () => {
      for await (const event of svc.generateDraftStream(
        run("tome", { useAI: true }),
        controller.signal,
      )) {
        events.push(event);
        if (event.type === "delta") {
          controller.abort();
          continueEditorial?.();
        }
      }
    })();
    await consuming;

    expect(complete).toHaveBeenCalledTimes(1);
    expect(completeStream).toHaveBeenCalledTimes(1);
    expect(receivedSignal).toBe(controller.signal);
    expect(events.filter((event) => event.type === "delta")).toHaveLength(1);
    expect(events.some((event) => event.type === "field")).toBe(false);
    expect(events.some((event) => event.type === "draft")).toBe(false);
  });

  it("turns structured holiday completion payloads into a final campaign draft", async () => {
    const json = JSON.stringify({
      title: "The First Spill of Neshur",
      summary: "A spring water-opening festival.",
      content: {
        overview: "A festival shaped by shared cisterns.",
        expandedObservance: { traditions: ["Open the measured sluice."] },
      },
      lore: { setting: "Neshur depends on shared meltwater." },
      observances: [
        {
          name: "The First Spill",
          type: "Seasonal civic festival",
          when: "The first reliable thaw",
          observers: ["Channel crews", "Terrace farmers"],
          traditions: ["Open the measured sluice."],
          tension: "A lower channel is leaking.",
        },
      ],
    });
    const completeStream = fakeCompleteStream(
      json,
      "The First Spill of Neshur",
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn(), completeStream },
    });

    const events = await collect(
      svc.generateDraftStream(run("holiday", { useAI: true })),
    );
    const finalDraft = events.find((event) => event.type === "draft")?.draft as
      | {
          title: string;
          content?: string;
          lore?: string;
          observances?: Array<{ traditions: string }>;
        }
      | undefined;

    expect(finalDraft?.title).toBe("The First Spill of Neshur");
    expect(finalDraft?.content).toContain("shared cisterns");
    expect(finalDraft?.lore).toContain("shared meltwater");
    expect(finalDraft?.observances?.[0]?.traditions).toContain(
      "Open the measured sluice.",
    );
  });

  it("streams delta/field events and yields one final draft event matching generateDraft's output", async () => {
    const json = aiJson("Aric Dawnward");
    const completeStream = fakeCompleteStream(json, "Aric Dawnward");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn(), completeStream },
    });

    const events = await collect(
      svc.generateDraftStream(run("npc", { useAI: true })),
    );

    expect(completeStream).toHaveBeenCalledTimes(1);
    expect(events[0]).toEqual({ type: "started" });
    expect(events.some((e) => e.type === "delta")).toBe(true);
    expect(events.some((e) => e.type === "field" && e.key === "title")).toBe(
      true,
    );
    const finalEvent = events.at(-1) as {
      type: string;
      draft: GeneratedDraft;
    };
    expect(finalEvent.type).toBe("draft");
    expect(finalEvent.draft.title).toBe("Aric Dawnward");
    expect(finalEvent.draft.sourceGeneratorId).toBe("npc");
  });

  it("retries on a banned title, then accepts a clean one, without falling back to local generation", async () => {
    const completeStream = vi
      .fn()
      .mockImplementationOnce(async function* () {
        yield { type: "complete" as const, text: aiJson("Vane-Smithe") };
      })
      .mockImplementationOnce(async function* () {
        yield { type: "complete" as const, text: aiJson("Aric Dawnward") };
      });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn(), completeStream },
    });

    const events = await collect(
      svc.generateDraftStream(
        run("npc", { useAI: true, vaultContext: ctx(["Vane"]) }),
      ),
    );

    expect(completeStream).toHaveBeenCalledTimes(2);
    const finalEvent = events.at(-1) as {
      type: string;
      draft: GeneratedDraft;
    };
    expect(finalEvent.draft.title).toBe("Aric Dawnward");
  });

  it("falls back to local generation when the stream yields invalid JSON", async () => {
    const completeStream = vi.fn(async function* () {
      yield { type: "complete" as const, text: "not valid json at all" };
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn(), completeStream },
    });

    const events = await collect(
      svc.generateDraftStream(run("faction", { useAI: true })),
    );

    const finalEvent = events.at(-1) as {
      type: string;
      draft: GeneratedDraft;
    };
    expect(finalEvent.type).toBe("draft");
    expect(finalEvent.draft.sourceGeneratorId).toBe("faction");
  });

  it("falls back to generateDraft's own buffered complete() call, still yielding started/draft, when completeStream is absent", async () => {
    const complete = vi.fn(async () => aiJson("Buffered Fallback"));
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const events = await collect(
      svc.generateDraftStream(run("npc", { useAI: true })),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(events[0]).toEqual({ type: "started" });
    const finalEvent = events.at(-1) as {
      type: string;
      draft: GeneratedDraft;
    };
    expect(finalEvent.type).toBe("draft");
    expect(finalEvent.draft.title).toBe("Buffered Fallback");
    expect(finalEvent.draft.sourceGeneratorId).toBe("npc");
  });

  it("falls back to generateDraft's own dungeon path for a multi-pass generator, not the generic stream branch", async () => {
    const completeStream = vi.fn();
    const complete = vi.fn(async () =>
      JSON.stringify({
        title: "The Bellfound Depths",
        summary: "s",
        throughline: "t",
        history: "h",
        currentState: "c",
        signatureFeature: "f",
        sectors: [],
        factionSituation: "fs",
        factions: [],
        secret: "sec",
        hazards: [],
        treasures: [],
        hooks: [],
      }),
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete, completeStream },
    });

    await collect(svc.generateDraftStream(run("dungeon", { useAI: true })));

    expect(completeStream).not.toHaveBeenCalled();
  });

  it("reports the real replayed flag from the stream's complete event, not a hardcoded false (#2423)", async () => {
    const completeStream = vi.fn(async function* () {
      yield {
        type: "complete" as const,
        text: aiJson("Aric Dawnward"),
        interactionId: "interaction-2",
        replayed: true,
      };
    });
    const onInteractionResult = vi.fn();
    const onPromptMetrics = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn(), completeStream },
      onInteractionResult,
      onPromptMetrics,
    });

    await collect(
      svc.generateDraftStream(
        run("npc", {
          useAI: true,
          interaction: {
            input: "delta request",
            previousInteractionId: "stale",
            replayPrompt: "full replay",
          },
        }),
      ),
    );

    expect(onInteractionResult).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionId: "interaction-2",
        replayed: true,
      }),
    );
    expect(onPromptMetrics).toHaveBeenCalledWith(
      expect.objectContaining({ replayed: true }),
    );
  });
});

describe("council-vote streamed generation", () => {
  const foundation = JSON.stringify({
    title: "The Salt Road Levy",
    summary: "A five-seat council must approve emergency funding.",
    lore: testCouncilFoundationLore(),
    labels: ["council-vote"],
    connections: [],
  });
  const paths = JSON.stringify({
    possiblePaths: testCouncilPaths(),
    followUpHooks: "## Follow-Up Hooks\nthey remember",
  });

  it("streams each council-vote pass and assembles the repaired output", async () => {
    let turn = 0;
    const sendStream = vi.fn(async function* () {
      const text = turn++ < 2 ? foundation : paths;
      yield { type: "started" as const };
      yield { type: "delta" as const, text };
      yield { type: "complete" as const, text };
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: vi.fn(),
        startChat: vi.fn(async () => ({ send: vi.fn(), sendStream })),
      },
    });

    const events = [] as Array<{ type: string; [key: string]: unknown }>;
    for await (const event of svc.generateDraftStream(
      run("council-vote", { useAI: true, options: { councilSize: "7" } }),
    )) {
      events.push(event);
    }

    expect(events.filter((event) => event.type === "phase")).toHaveLength(4);
    expect(sendStream).toHaveBeenCalledTimes(4);
    expect(events.at(-1)).toMatchObject({
      type: "draft",
      draft: {
        title: "The Salt Road Levy",
        lore: expect.stringContaining("### Possible Paths"),
      },
    });
  });

  it("falls back without a streamed chat session", async () => {
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: vi.fn() },
    });

    const events = [] as Array<{ type: string; [key: string]: unknown }>;
    for await (const event of svc.generateDraftStream(
      run("council-vote", { useAI: true }),
    )) {
      events.push(event);
    }

    expect(events[0]).toEqual({ type: "started" });
    expect(events.at(-1)).toMatchObject({
      type: "draft",
      draft: { sourceGeneratorId: "council-vote" },
    });
  });
});

describe("staged dungeon generation", () => {
  const stageReply = (message: string) => {
    const ids = [...message.matchAll(/sector-\d+/g)].map((m) => m[0]);
    const plan = [...new Set(ids)];
    if (message.includes("Coherence review")) return { issues: [] };
    if (message.includes("Stage 1 of 3")) {
      return {
        title: "The Bellfound Depths",
        summary: "s",
        throughline: "t",
        history: "h",
        currentState: "c",
        signatureFeature: "sf",
        secret: "x",
        sectorBriefs: plan.map((id) => ({ id, brief: "b" })),
      };
    }
    if (message.includes("Stage 2 of 3")) {
      return {
        sectors: plan.map((id, i) => ({
          id,
          name: `Hollow ${i + 1}`,
          description: "d",
          stockDetail: `idol ${i + 1}`,
        })),
        hazards: ["steam", "a tilted floor"],
        treasures: ["signet", "a maker's mark"],
        hooks: ["bounty", "a missing salvage crew"],
      };
    }
    const f = (name: string, id: string, goal: string) => ({
      name,
      identity: "i",
      virtue: "Patient",
      vice: "Greedy",
      goal,
      drive: "x",
      obstacle: "steam blocks the way",
      origin: "o",
      belief: "b",
      territorySectorIds: [id],
      presence: [{ sectorId: id, detail: `${name} camp here` }],
      strength: "gear",
      leader: { name: `${name} Lead`, description: "d" },
      notable: { name: `${name} Second`, description: "d" },
      relationship: "stalls",
    });
    return {
      factionSituation: "Both want it.",
      factions: [
        f("Lantern Wrights", plan[0], "Cap the steam"),
        f("Weir Wardens", plan[1], "Seal the signet away"),
      ],
    };
  };

  it("builds the delve in stages and carries the request context", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const onDungeonStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onDungeonStagedStats,
    });
    const generated = await svc.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        instructions: "Keep it damp.",
        options: { scale: "Small Lair (2 Sectors)" },
      }),
    );
    // Three stages plus the coherence review.
    expect(complete).toHaveBeenCalledTimes(4);
    expect(onDungeonStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "staged", aiCalls: 4 }),
    );
    expect(generated.content).toContain("**Held by Lantern Wrights:**");
    expect(complete.mock.calls[0][0]).toContain("Keep it damp.");
    expect(generated.title).toBe("The Bellfound Depths");
    expect(generated.content).toContain("Hollow 1");
  });

  it("falls back to the one-pass route when a stage is unusable", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const onDungeonStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onDungeonStagedStats,
    });
    const generated = await svc.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        options: { scale: "Small Lair (2 Sectors)" },
      }),
    );
    // Stage 1 (2 attempts) fails, then the one-pass route runs and local output ships.
    expect(complete.mock.calls.length).toBeGreaterThan(2);
    expect(generated.title).toBeTruthy();
    expect(onDungeonStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "fell-back",
        stoppedAt: "foundation",
      }),
    );
  });

  it("keeps a continuity thread on the one-pass route", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    await svc.generateDraft(
      run("dungeon", {
        useAI: true,
        themeId: "fantasy",
        options: { scale: "Small Lair (2 Sectors)" },
        interaction: {
          input: "Generate the next delve.",
          previousInteractionId: "interaction-previous",
          store: true,
        },
      }),
    );
    expect(complete.mock.calls[0][1]).not.toContain(
      "this is the foundation stage",
    );
    expect(complete.mock.calls[0][2]?.interaction?.previousInteractionId).toBe(
      "interaction-previous",
    );
  });
});

describe("staged adventure generation", () => {
  // The staged route builds its plan with Math.random (#6147); a fixed seed
  // gives a plan these stage replies fit, so the call counts are exact.
  beforeEach(() => {
    vi.spyOn(Math, "random").mockImplementation(seeded(1));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const location = (
    name: string,
    extra: Partial<{
      isEntry: boolean;
      connectsTo: string[];
    }> = {},
  ) => ({
    name,
    slot: { "Copper Market": "n1", "Salt Stair": "n2", "Bell Wharf": "n3" }[
      name
    ],
    isEntry: extra.isEntry ?? false,
    connectsTo: extra.connectsTo ?? [],
    description: "Lamplit stone.",
    hazard: "Slick cobbles and press-gang ambushes.",
    role: "r",
    relation: "rel",
    leverage: "l",
    // Dilemmas are capped across the cast (#6080); the NPCs carry them.
    dilemma: "",
  });
  const npc = (
    name: string,
    extra: Partial<{
      operatesAt: string;
      opposes: string;
      agenda: string;
    }> = {},
  ) => ({
    name,
    operatesAt: extra.operatesAt ?? "Copper Market",
    opposes: extra.opposes ?? "Iko Brand",
    agenda: extra.agenda ?? `Advance ${name}'s claim`,
    tactic: "Bribes dockside lookouts.",
    role: "Fence",
    relation: "rel",
    goal: "Get paid",
    secret: "s",
    leverage: "l",
    dilemma: `Trust or betray ${name}.`,
  });
  const item = (title: string) => ({
    title,
    text: `${title} by the tide.`,
    involves: ["Agatha Whitcombe"],
  });
  const CAST_NAMES = [
    "Iko Brand",
    "Agatha Whitcombe",
    "Ada Quill",
    "Tobin Reed",
  ];
  const CAST_AGENDAS = [
    "Burn the ledger before the audit",
    "Sell the ledger to the highest bidder",
    "Clear a brother's name with the ledger",
    "Return the ledger and leave the harbour alive",
    "Copy the ledger for the magistrate",
    "Keep the ledger's debts from being called in",
  ];
  const stageReply = (message: string) => {
    if (message.includes("FINAL CHECK: adventure consistency")) {
      return {
        checks: Object.fromEntries(
          [
            "antagonist",
            "causality",
            "resolution",
            "timeline",
            "agency",
            "repetition",
            "continuity",
            "redundancy",
          ].map((id) => [id, { ok: true, problem: "" }]),
        ),
        revisions: [],
      };
    }
    if (message.includes("STAGE 1 OF 3")) {
      return {
        title: "The Copper Ledger",
        summary: "A courier carries a stolen book.",
        throughline: "A fence hid the ledger before sunset.",
        coldOpen:
          "Rain hammers the Copper Market as a dying courier drops the ledger.",
        initialSituation: "The ledger is at the Copper Market.",
        primaryObjective: "Recover the ledger before sunset.",
        hiddenTruth:
          "Iko Brand hired Agatha Whitcombe to fake the theft before the audit.",
        midpointTurn:
          "The harbour watch seals Salt Stair, forcing a race before sunset.",
        villain: "",
        endings: {
          threatRule:
            "The buyer nears as sunset does; the ledger stops the sale.",
          success: "The ledger proves the theft was faked.",
          timeRunsOut: "The buyer burns the only proof.",
          villainWins: "",
        },
        assets: [
          { name: "Ledger", status: "essential", place: "Copper Market" },
        ],
      };
    }
    if (message.includes("STRUCTURE STAGE")) {
      // A fill reply (#6147): pick plan A and word it; ids it does not have are ignored.
      return {
        plan: "A",
        places: Object.fromEntries(
          [1, 2, 3, 4, 5, 6].map((i) => [`n${i}`, `a harbour place ${i}`]),
        ),
        conclusions: Object.fromEntries(
          [1, 2, 3].map((i) => [
            `k${i}`,
            `Agatha Whitcombe hid ledger page ${i}`,
          ]),
        ),
        factions: {
          f1: "the dock gang",
          f2: "the harbour watch",
          f3: "the guild",
        },
        objectiveNeeds: "the Copper Ledger",
        finaleOnly: "the ford hears no other oath",
        midpointAction: "the bell is rung",
        clock: null,
      };
    }
    if (message.includes("STAGE 2 OF 3")) {
      return {
        keyLocations: [
          location("Copper Market", {
            isEntry: true,
            connectsTo: ["Salt Stair"],
          }),
          location("Salt Stair", { connectsTo: ["Copper Market"] }),
          location("Bell Wharf", { connectsTo: ["Salt Stair"] }),
        ],
        // One npc per person slot the plan fixes (#6147); code writes where
        // each operates and whom they oppose.
        npcs: [...message.matchAll(/^- (p\d+): /gm)].map(([, slot], i) => ({
          ...npc(CAST_NAMES[i] ?? `Courier ${i + 1}`, {
            operatesAt: "",
            opposes: "",
            agenda: CAST_AGENDAS[i % CAST_AGENDAS.length]!,
          }),
          // One dilemma, as the cast check asks for.
          ...(i > 0 ? { dilemma: "" } : {}),
          // The objective recovers something, so whoever holds it is marked (#6121).
          holdsTarget: true,
          slot,
        })),
      };
    }
    return {
      threats: [item("Rival Crew")],
      discoveries: [
        {
          ...item("Coded Note"),
          conclusion: "k1",
          foundAt: ["Copper Market", "Salt Stair"],
          opens: "Bell Wharf",
          foreshadowsMidpoint: true,
          involves: ["Copper Market", "Salt Stair"],
        },
        {
          ...item("Torn Map"),
          conclusion: "k2",
          foundAt: ["Salt Stair", "Copper Market"],
          opens: "Bell Wharf",
          foreshadowsMidpoint: true,
          involves: ["Copper Market"],
        },
      ],
      escalationBeats: [
        {
          phase: "Act I",
          trigger: "Harbour bell tolls",
          consequence: "Agatha Whitcombe shifts the ledger to Salt Stair.",
          involves: ["Agatha Whitcombe", "Salt Stair"],
        },
        {
          phase: "Act II",
          trigger: "Watch cordon tightens",
          consequence:
            "Iko Brand moves armed thugs onto the stairs. If they never go to Salt Stair, Iko Brand posts them at Bell Wharf instead.",
          involves: ["Iko Brand", "Copper Market"],
        },
        {
          phase: "Act III",
          trigger: "Ledger changes hands",
          consequence: "Agatha Whitcombe and Iko Brand meet on Salt Stair.",
          involves: ["Agatha Whitcombe", "Salt Stair"],
        },
      ],
      climaxSetPieces: [
        {
          title: "Showdown at Bell Wharf",
          location: "Bell Wharf",
          situation: "Both factions corner the couriers above the tide.",
          dynamicElements: "Slick steps and swinging crane hooks.",
          stakes: "Who walks away with the Copper Ledger.",
          involves: ["Bell Wharf", "Iko Brand"],
        },
      ],
      complications: [item("Closing Bell"), item("Watch Patrol")],
      rewards: [
        {
          title: "Favour",
          text: "The magistrate owes you.",
          involves: ["Agatha Whitcombe"],
        },
      ],
      outcomes: [item("Ledger Exposed"), item("Ledger Burned")],
      hooks: [
        { title: "Plea", text: "Agatha begs.", involves: ["Agatha Whitcombe"] },
        {
          title: "Bounty",
          text: "A reward is posted.",
          involves: ["Iko Brand"],
        },
      ],
    };
  };
  const adventureRun = (overrides: Partial<GeneratorRunRequest> = {}) =>
    run("adventure", {
      useAI: true,
      themeId: "fantasy",
      ...overrides,
      options: {
        scale: "One-Shot (Single Session)",
        ...overrides.options,
      },
    });

  it("builds the adventure in stages and carries the request context", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const onAdventureStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onAdventureStagedStats,
    });
    const generated = await svc.generateDraft(
      adventureRun({ instructions: "Keep it rainy." }),
    );
    expect(complete).toHaveBeenCalledTimes(5);
    expect(
      complete.mock.calls.every(([message]) =>
        message.includes("Keep it rainy."),
      ),
    ).toBe(true);
    // The story ideas are fetched on demand, so make sure one still arrives.
    expect(complete.mock.calls[0]![0]).toMatch(/Story angle: [^{}|]+/);
    expect(onAdventureStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "staged", aiCalls: 5 }),
    );
    expect(generated.title).toBe("The Copper Ledger");
    expect(generated.content).toContain("Copper Market");
  });

  it("falls back to the generic route when a stage is unusable", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const onAdventureStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onAdventureStagedStats,
    });
    const generated = await svc.generateDraft(adventureRun());
    // Two failed situation attempts, then one generic call, then local output.
    expect(complete).toHaveBeenCalledTimes(3);
    expect(complete.mock.calls[2][0]).not.toContain("STAGE 1 OF 3");
    expect(complete.mock.calls[2][0]).toContain("Story angle: ");
    expect(generated.title).toBeTruthy();
    expect(onAdventureStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "fell-back", stoppedAt: "situation" }),
    );
  });

  it.each([
    ["staged: false", { options: { staged: false } }],
    [
      "a continuity thread",
      {
        interaction: {
          input: "Generate the next adventure.",
          previousInteractionId: "interaction-previous",
          store: true,
        },
      },
    ],
  ])("keeps %s on the generic route", async (_label, overrides) => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    await svc.generateDraft(adventureRun(overrides));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).not.toContain("STAGE 1 OF 3");
  });

  it("stops on cancellation without running the generic route", async () => {
    const controller = new AbortController();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => {
      controller.abort();
      return JSON.stringify(stageReply("STAGE 1 OF 3"));
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    await expect(
      svc.generateDraft(adventureRun(), controller.signal),
    ).rejects.toThrow();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("runs the staged route from the streaming entry point too", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const completeStream = vi.fn(async function* () {
      yield { type: "complete" as const, text: "{}" };
    });
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete, completeStream },
    });
    const events: Array<{ type: string; draft?: GeneratedDraft }> = [];
    for await (const e of svc.generateDraftStream(adventureRun())) {
      events.push(e as never);
    }
    expect(completeStream).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(5);
    expect(events.find((e) => e.type === "draft")?.draft?.title).toBe(
      "The Copper Ledger",
    );
  });
});

describe("staged heist generation", () => {
  const stage1 = {
    title: "The Sunstone Chalice Lift",
    summary:
      "Infiltrate the Temple Reliquary and retrieve the Sunstone Chalice before dawn prayer.",
    score:
      "Steal the Sunstone Chalice from beneath the Temple Reliquary before the bells toll dawn. Keep it shadowy.",
    objective:
      "The Sunstone Chalice sits inside a consecrated alcove on the high altar floor.\n- **The catch**: Fragile — three hard impacts will crack the sacred crystal.\n- **Pressure**: Each impact advances a damage clock.",
    casing: [
      {
        label: "Entry vector",
        detail:
          "A service tunnel under the south cloister is unlocked during the midnight candle replacement shift.",
      },
      {
        label: "Known obstacle",
        detail:
          "The inner cloister gates are locked and guarded by two veteran Templars.",
      },
      {
        label: "The objective",
        detail:
          "The Sunstone Chalice rests upon an elevated dais, illuminated by eternal sacred oil lamps.",
      },
    ],
  };
  const stage2 = {
    hiddenFactor:
      "The midnight candle attendant is actually an undercover inquisitor watching for thieves.",
    rings: {
      perimeter:
        "Templar sentries patrol the cloister courtyard. Pass by timing their lantern sweep, by wearing pilgrim vestments, or by scaling the shadowed buttress wall.",
      access:
        "A locked oak portcullis bars access to the high altar hall. Pass by picking the lever lock, by presenting stolen deacon keys, or by crawling through the service heating ducts.",
      inner:
        "The inner reliquary sanctum guards the Sunstone Chalice behind an altar cage. Pass by using the deacon's prayer phrase, by quietly lifting the brass hinges, or by dispelling the glass seal with alchemical acid.",
    },
  };
  const stage3 = {
    quickReference:
      "- **Objective**: Steal the Sunstone Chalice.\n- **Primary obstacle**: Patrols and locked gates.\n- **Hidden factor**: Undercover inquisitor.\n- **Point of no return**: Lifting the chalice.\n- **Pressure**: Three strikes crack it.\n- **Default complication**: Early bells.\n- **Escape problem**: Service tunnel seals.",
    alarmTrack: [
      {
        level: 0,
        label: "Quiet",
        detail: "Routine prayers and silent patrols.",
      },
      {
        level: 1,
        label: "Suspicion",
        detail: "A templar notices an unlatched gate and doubles back.",
      },
      {
        level: 2,
        label: "Alert",
        detail: "Bells begin tolling and cloister gates are barred.",
      },
      {
        level: 3,
        label: "Lockdown",
        detail: "Heavy iron grates drop over courtyard arches.",
      },
      {
        level: 4,
        label: "Lethal Response",
        detail:
          "The Grand Inquisitor mobilises the elite templar strike squads to hunt the intruders.",
      },
    ],
    complications: [
      {
        label: "Early Bells (default)",
        detail:
          "The dawn prayer starts fifteen minutes earlier than scheduled.",
      },
      {
        label: "Rival Syndicate",
        detail: "A rival thief team is already working on the south gate.",
      },
      {
        label: "Holy Oil Spill",
        detail: "An overturned lantern sets the vestry curtains ablaze.",
      },
    ],
    moment:
      "Once the chalice is lifted from the altar dais, the ward dispels. A deacon checks the altar twenty minutes later.",
    getaway:
      "The south cloister tunnel remains open until the alarm bells toll. Otherwise, escape via the west bell tower ropes.\n**Pursuit**: Templar horsemen follow along the river road.",
    flashbacks: [
      "A bribed monk who left a side window unfastened.",
      "Forged deacon robes tailored for the heist.",
      "A sleep draught slipped into the kennel master's wine.",
      "A copy of the templar patrol schedule acquired last week.",
    ],
  };

  const stageReply = (message: string) => {
    if (message.includes("STAGE 1 OF 3")) {
      return stage1;
    }
    if (message.includes("STAGE 2 OF 3")) {
      return stage2;
    }
    if (message.includes("STAGE 3 OF 3")) {
      return stage3;
    }
    if (message.includes("Audit this generated tabletop RPG heist")) {
      return { verdict: "clean", issues: [] };
    }
    throw new Error(`Unexpected message: ${message.slice(0, 80)}`);
  };

  const heistRun = (overrides: Partial<GeneratorRunRequest> = {}) =>
    run("heist", {
      useAI: true,
      themeId: "fantasy",
      options: {
        heistType: "Theft",
        targetType: "Temple Reliquary",
        prize: "Sunstone Chalice",
      },
      ...overrides,
    });

  it("builds the heist in stages and carries the request context", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const onHeistStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onHeistStagedStats,
    });
    const generated = await svc.generateDraft(
      heistRun({ instructions: "Keep it shadowy." }),
    );
    expect(complete).toHaveBeenCalledTimes(4);
    expect(
      complete.mock.calls.every(([message]) =>
        message.includes("Keep it shadowy."),
      ),
    ).toBe(true);
    expect(onHeistStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "staged", aiCalls: 4 }),
    );
    expect(generated.title).toBe("The Sunstone Chalice Lift");
    expect(generated.lore).toContain("### Security Rings");
    expect(generated.lore).toContain("### Alarm Track");
  });

  it("falls back to the generic route when a stage is unusable", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const onHeistStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onHeistStagedStats,
    });
    const generated = await svc.generateDraft(heistRun());
    // Two failed stage 1 attempts, then one generic call, then local output.
    expect(complete).toHaveBeenCalledTimes(3);
    expect(complete.mock.calls[2][0]).not.toContain("STAGE 1 OF 3");
    expect(generated.title).toBeTruthy();
    expect(onHeistStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "fell-back", stoppedAt: "objective" }),
    );
  });

  it.each([
    ["staged: false", { options: { staged: false } }],
    [
      "a continuity thread",
      {
        interaction: {
          input: "Plan another heist.",
          previousInteractionId: "interaction-previous",
          store: true,
        },
      },
    ],
  ])("keeps %s on the generic route", async (_label, overrides) => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    await svc.generateDraft(heistRun(overrides));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).not.toContain("STAGE 1 OF 3");
  });

  describe("staged tome generation", () => {
    const tomeStage1 = {
      title: "The Cinnabar Liturgy",
      summary:
        "An illuminated fourteenth-century ritual codex from the scriptorium of Saint Jude.",
      canonicalFacts: {
        centralRule:
          "The reader must invert the second purification chant before lighting the brazier.",
        productionMethod: "Handwritten vellum codex with vermilion ink",
        errorSource:
          "Brother Cyprian omitted the conditional qualifier during transcription.",
        bookClaim: "The rite grants communion with the primordial fire.",
        deception: "The rite consumes the celebrant in unquenchable ash.",
        objectiveTruth: "The rite awakens an imprisoned cinder-elemental.",
        actionableClue:
          "Scraped parchment under ultraviolet reveals the expunged negative particle.",
      },
      physicalDescription:
        "Bound in cracked calfskin over oak boards with iron clasps. Heavy vellum leaves, ruled in faint lead. Seven leaves are excised from the third quire, leaving ragged stubs.",
      provenance:
        "Composed circa 1340 by an anonymous heresy in the Marches. Copied by Brother Cyprian at Saint Jude, where an inquisitorial visit suppressed it. Passed through private antiquarian sales to the current vault archive.",
      groundTruth: {
        bookClaims: "The rite grants communion with the primordial fire.",
        deception: "The rite consumes the celebrant in unquenchable ash.",
        objectiveTruth: "The rite awakens an imprisoned cinder-elemental.",
        actionableClue:
          "Scraped parchment under ultraviolet reveals the expunged negative particle.",
      },
      connectedEntities: {
        author: "Anonymous Marcher heretic",
        custodian: "The Dunwich Archive",
        interestedFaction: "The Cinder-Order",
        associatedLocation: "The Sunken Scriptorium",
      },
      labels: ["tome", "forbidden-book", "grimoire", "item"],
      connections: [
        {
          targetTitle: "The Dunwich Archive",
          relationship: "Current custodian",
        },
      ],
    };

    const tomeStage2 = {
      contents: `The text outlines the ninefold descent through ash and smoke to the subterranean fire-well.
> "Let the supplicant turn their face from the east, pouring the salt into the dying ember while chanting the nine names backwards."
A careful reader who compares the marginal gloss with the erased rubric discovers that the expunged negative particle changes an invitation into an unbinding rite that awakens an imprisoned cinder-elemental.`,
      risks:
        "Handling the leaves transfers a bitter, sulfurous residue causing chemical burns and persistent fever. Prolonged meditation prompts vivid hallucinations of burning spires.",
      quickChecks: {
        deciphering:
          "Requires two days of study and a DC 14 Classical Latin or Occult comprehension check.",
        failureCondition:
          "Failing to invert the second purification chant causes the brazier flame to detonate outward, inflicting severe concussive and burn trauma.",
        safeHandling:
          "Handle only with oiled calfskin gloves in a well-ventilated chamber.",
      },
    };

    const tomeStage3 = {
      adventureHooks: [
        "1. The Ragged Stubs: An antiquarian hires the party to track down the seven excised leaves taken during the 1842 library heist.",
        "2. The Cinder-Order Demand: A secretive occult cell attempts to burgle the Dunwich Archive to secure the codex before solstice.",
        "3. Echoes from the Scriptorium: Smoke rises from the Sunken Scriptorium, where a desperate novice is reciting the uncorrected litany.",
      ],
    };

    const tomeStageReply = (message: string) => {
      if (/stage 1 of 3/i.test(message)) return tomeStage1;
      if (/stage 2 of 3/i.test(message)) return tomeStage2;
      if (/stage 3 of 3/i.test(message)) return tomeStage3;
      if (message.includes("Audit this generated tabletop RPG tome")) {
        return { verdict: "clean", issues: [] };
      }
      throw new Error(`Unexpected message: ${message.slice(0, 80)}`);
    };

    const tomeRun = (overrides: Partial<GeneratorRunRequest> = {}) =>
      run("tome", {
        useAI: true,
        themeId: "fantasy",
        options: {
          focus: "Ritual Magic",
          bookState: "Damaged",
        },
        ...overrides,
      });

    it("builds the tome in stages and carries the request context", async () => {
      const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
        JSON.stringify(tomeStageReply(message)),
      );
      const onTomeStagedStats = vi.fn();
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
        onTomeStagedStats,
      });
      const generated = await svc.generateDraft(
        tomeRun({ instructions: "Keep it ominous and esoteric." }),
      );
      expect(complete).toHaveBeenCalledTimes(3);
      expect(
        complete.mock.calls.every(([message]) =>
          message.includes("Keep it ominous and esoteric."),
        ),
      ).toBe(true);
      expect(onTomeStagedStats).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: "staged", aiCalls: 3 }),
      );
      expect(generated.title).toBe("The Cinnabar Liturgy");
      expect(generated.content).toContain("Physical Description & Format");
      expect(generated.lore).toContain("Ground Truth for the GM");
      expect(generated.lore).toContain("Quick Checks & Mechanics");
    });

    it("falls back to the two-pass / generic route when a stage is unusable", async () => {
      const complete = vi.fn<AIGeneratorGateway["complete"]>(
        async () => "nope",
      );
      const onTomeStagedStats = vi.fn();
      const svc = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete },
        onTomeStagedStats,
      });
      const generated = await svc.generateDraft(tomeRun());
      // Two failed stage 1 attempts, then two-pass fallback (which fails and falls back to local).
      expect(complete.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(generated.title).toBeTruthy();
      expect(onTomeStagedStats).toHaveBeenCalledWith(
        expect.objectContaining({
          outcome: "fell-back",
          stoppedAt: "provenance",
        }),
      );
    });

    it.each([
      ["staged: false", { options: { staged: false } }],
      [
        "a continuity thread",
        {
          interaction: {
            input: "Describe another chapter.",
            previousInteractionId: "interaction-previous",
            store: true,
          },
        },
      ],
    ])(
      "keeps %s on the generic / two-pass route",
      async (_label, overrides) => {
        const complete = vi.fn<AIGeneratorGateway["complete"]>(
          async () => "nope",
        );
        const svc = new CampaignGeneratorService({
          aiPolicy: { isEnabled: true, isAvailable: true },
          aiGateway: { complete },
        });
        await svc.generateDraft(tomeRun(overrides));
        // First call won't be staged Stage 1 of 3
        expect(/stage 1 of 3/i.test(complete.mock.calls[0][0])).toBe(false);
      },
    );
  });
});

describe("staged villain generation", () => {
  const stageReply = (message: string) => {
    if (message.includes("STAGE 1 OF 4")) return VALID_CONCEPT;
    if (message.includes("STAGE 2 OF 4")) return VALID_ORGANISATION;
    if (message.includes("STAGE 3 OF 4")) return VALID_PLAN;
    if (message.includes("STAGE 4 OF 4")) return VALID_ENDING;
    if (message.includes("Coherence review of a finished villain.")) {
      return { verdict: "clean", issues: [] };
    }
    throw new Error(`Unexpected message: ${message.slice(0, 80)}`);
  };

  const villainRun = (overrides: Partial<GeneratorRunRequest> = {}) =>
    run("villain", {
      useAI: true,
      themeId: "fantasy",
      options: { archetype: "Corrupt Ruler", worldRelation: "Predator" },
      ...overrides,
    });

  it("builds the villain in stages and carries the request context", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const onVillainStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onVillainStagedStats,
    });
    const generated = await svc.generateDraft(
      villainRun({ instructions: "Keep it about the harbour." }),
    );
    expect(complete).toHaveBeenCalledTimes(5);
    expect(
      complete.mock.calls.every(([message]) =>
        message.includes("Keep it about the harbour."),
      ),
    ).toBe(true);
    expect(onVillainStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "staged", aiCalls: 5 }),
    );
    expect(generated.title).toBe("Ottoline Brack, the Quiet Toll");
    expect(generated.lore).toContain("### Lieutenants & Inner Circle");
    expect(generated.lore).toContain("Dependency chain (required stages):");
    expect(generated.lore).toContain("### Villain at a Glance");
  });

  it("falls back to the generic route when a stage is unusable", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const onVillainStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onVillainStagedStats,
    });
    const generated = await svc.generateDraft(villainRun());
    // Two failed stage 1 attempts, then one generic call, then local output.
    expect(complete).toHaveBeenCalledTimes(3);
    expect(complete.mock.calls[2][0]).not.toContain("STAGE 1 OF 4");
    expect(generated.title).toBeTruthy();
    expect(onVillainStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "fell-back", stoppedAt: "concept" }),
    );
  });

  it("passes cancellation through to an in-flight generic fallback", async () => {
    const controller = new AbortController();
    let startGeneric: (() => void) | undefined;
    const genericStarted = new Promise<void>((resolve) => {
      startGeneric = resolve;
    });
    const complete = vi.fn<AIGeneratorGateway["complete"]>(
      async (message, _instruction, options) => {
        if (message.includes("STAGE 1 OF 4")) return "nope";
        startGeneric?.();
        return await new Promise<string>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        });
      },
    );
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const generation = svc.generateDraft(villainRun(), controller.signal);
    await genericStarted;
    expect(complete.mock.calls.at(-1)?.[2]?.signal).toBe(controller.signal);
    controller.abort();

    await expect(generation).rejects.toMatchObject({ name: "AbortError" });
    expect(complete).toHaveBeenCalledTimes(3);
  });

  it("keeps the villain off names the vault already uses", async () => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (message) =>
      JSON.stringify(stageReply(message)),
    );
    const onVillainStagedStats = vi.fn();
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
      onVillainStagedStats,
    });
    const request = villainRun();
    await svc.generateDraft({
      ...request,
      vaultContext: {
        ...({} as NonNullable<GeneratorRunRequest["vaultContext"]>),
        existingTitles: ["Ottoline Brack"],
        bannedNames: [],
        categoryLabels: [],
        applyTemplate: false,
        neighbors: [],
        worldSample: [],
      },
    });
    expect(complete.mock.calls[0][0]).toContain("Ottoline Brack");
    expect(onVillainStagedStats).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "fell-back", stoppedAt: "concept" }),
    );
  });

  it.each([
    ["staged: false", { options: { staged: false } }],
    [
      "a continuity thread",
      {
        interaction: {
          input: "Write another villain.",
          previousInteractionId: "interaction-previous",
          store: true,
        },
      },
    ],
  ])("keeps %s on the generic route", async (_label, overrides) => {
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => "nope");
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });
    await svc.generateDraft(villainRun(overrides));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).not.toContain("STAGE 1 OF 4");
  });
});
