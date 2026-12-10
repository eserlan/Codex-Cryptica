import { describe, expect, it } from "vitest";
import { GuestExporter } from "@codex/vault-engine";
import { buildMagicSystemImportDrafts } from "generator-engine/public-magic-system";
import type { Entity } from "schema";
import { SLUG_GUIDES } from "./generator-page-guides";
import { slugDrafts } from "./generator-page-drafts";
import { slugMeta } from "./generator-page-meta";
import {
  getGeneratorContinuationConfig,
  shouldShowGeneratorContinuation,
} from "./generator-continuation";

describe("Magic System editorial and vault contract", () => {
  it("teaches actual form controls without em/en dashes and avoids reserved examples", () => {
    const guide = SLUG_GUIDES["magic-system"]!;
    const fullGuideText = [
      guide.summary,
      ...guide.tips.map((tip) => `${tip.title} ${tip.detail}`),
    ].join(" ");

    for (const label of [
      "System Design",
      "Primary Capabilities",
      "Limits & Costs (Optional)",
      "Source & Access",
      "Failure Behaviour",
      "Learning & Progression",
      "World Impact Focus",
      "Optional Campaign Context",
    ]) {
      expect(fullGuideText).toContain(label);
    }

    expect(fullGuideText).not.toMatch(/[–—]/);
    expect(guide.links?.length).toBeGreaterThanOrEqual(3);
    for (const link of guide.links ?? []) {
      expect(link.href.startsWith("/answers/")).toBe(true);
    }

    const reserved = ["Ash-Weaving", "Harbour Cords", "Kiln-Glass Sigils"];
    const example = slugDrafts["magic-system"]!;
    for (const forbidden of reserved) {
      expect(example.title).not.toContain(forbidden);
      expect(example.content).not.toContain(forbidden);
    }
  });

  it("preloads Tide-Mark Reckoning with GM secrets strictly excluded from public content and guest exports", () => {
    const draft = slugDrafts["magic-system"]!;
    expect(draft.type).toBe("note");
    expect(draft.kind).toBe("magic-system");
    expect(draft.title).toBe("Tide-Mark Reckoning");
    expect(draft.magicSystem).toBeDefined();

    const doc = draft.magicSystem!;
    expect(doc.institution.title).toBe("The Estuarine Assay Guild");
    expect(doc.resource.title).toBe("Salt-Pitted Tuning Chimes");
    expect(draft.content).not.toContain(doc.institution.secret);
    expect(draft.content).not.toContain(doc.resource.gmSecret);
    expect(draft.lore).toContain(doc.institution.secret);
    expect(draft.lore).toContain(doc.resource.gmSecret);

    const importDrafts = buildMagicSystemImportDrafts(doc);
    expect(importDrafts).toHaveLength(3);
    const entities: Entity[] = importDrafts.map((item, idx) => ({
      id: `ex-${idx}`,
      type: item.type,
      kind: item.kind,
      title: item.title,
      content: item.content,
      lore: item.lore,
      labels: item.labels,
      status: item.status,
      aliases: [],
      connections: [],
    }));
    const bundle = GuestExporter.export({
      entities,
      defaultVisibility: "visible",
      activeTheme: { primaryColor: "#000000" },
      publishId: "example-magic-system",
      vaultTitle: "Test",
      publisherVersion: "test",
    });
    const serialized = JSON.stringify(bundle);
    expect(serialized).toContain("Tide-Mark Reckoning");
    expect(serialized).not.toContain(doc.institution.secret);
    expect(serialized).not.toContain(doc.resource.gmSecret);
  });

  it("provides truthful FAQs, verified links and near-result continuation config", () => {
    const meta = slugMeta["magic-system"];
    expect(meta.canonicalPath).toBe("/generators/magic-system");
    expect(meta.ogImage).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-magic-system.png",
    );
    expect(meta.faqs?.length).toBeGreaterThanOrEqual(4);
    expect(
      meta.faqs?.map((f) => `${f.question} ${f.answer}`).join(" "),
    ).not.toMatch(/[–—]/);

    const brokenLinks = [
      "/topics/magic-systems",
      "/answers/how-do-you-evaluate-a-magic-system",
      "/tools/magic-system-evaluator",
      "/resources/magic-system-evaluation-worksheet",
    ];
    const allLinks = [
      ...(meta.relatedLinks ?? []).map((l) => l.href),
      ...(SLUG_GUIDES["magic-system"]?.links ?? []).map((l) => l.href),
    ];
    for (const dead of brokenLinks) {
      expect(allLinks).not.toContain(dead);
    }

    const continuation = getGeneratorContinuationConfig("magic-system");
    expect(continuation).toMatchObject({
      placement: "near-result",
      ctaLabel: "Add to my Codex",
    });
    expect(
      [
        continuation!.headline,
        continuation!.summary,
        ...continuation!.capabilities,
      ].join(" "),
    ).not.toMatch(/[–—]/);

    expect(
      shouldShowGeneratorContinuation({
        generatorType: "magic-system",
        userGenerationSucceeded: true,
        isExampleDraft: false,
        isBusy: false,
        variant: "default",
      }),
    ).toBe(true);
    expect(
      shouldShowGeneratorContinuation({
        generatorType: "magic-system",
        userGenerationSucceeded: true,
        isExampleDraft: true,
        isBusy: false,
        variant: "default",
      }),
    ).toBe(false);
  });
});
