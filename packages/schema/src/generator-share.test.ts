import { describe, expect, it } from "vitest";
import {
  GeneratorShareCreateSchema,
  GeneratorShareSchema,
  GENERATOR_SHARE_LIMITS,
} from "./generator-share";

const valid = {
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nA watchful guide.",
  metadata: { generatorPath: "/generators/npc", description: "A guide." },
};

describe("generator share schemas", () => {
  it("accepts the text-only create contract", () => {
    expect(GeneratorShareCreateSchema.parse(valid)).toEqual(valid);
  });

  it("rejects arbitrary routes and binary-looking payload fields", () => {
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, generatorPath: "/app" },
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        image: "data:image/png;base64,abc",
      }).success,
    ).toBe(false);
  });

  it("bounds content and labels", () => {
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        content: "x".repeat(GENERATOR_SHARE_LIMITS.maxContentLength + 1),
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: {
          ...valid.metadata,
          labels: [
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
          ],
        },
      }).success,
    ).toBe(false);
  });

  it("requires a public snapshot to have a valid share ID slug and timestamp", () => {
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
      }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "not_valid_slug",
        createdAt: "2026-09-13T12:00:00Z",
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "yesterday",
      }).success,
    ).toBe(false);
  });
});

it("accepts illustration references and rejects arbitrary image addresses", () => {
  const share = (illustrationId: string) =>
    GeneratorShareCreateSchema.safeParse({
      ...valid,
      metadata: { ...valid.metadata, illustrationId },
    });
  expect(share("loc-fantasy-castle-02").success).toBe(true);
  expect(share("https://example.org/image").success).toBe(false);
});

describe("portrait and public asset allowlist validation", () => {
  const portraitUrl =
    "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp";
  const screenshotUrl =
    "https://assets.codexcryptica.com/screenshots/generator-npc.jpg";

  it("accepts allowlisted portrait metadata on create and read schemas", () => {
    const metadata = {
      ...valid.metadata,
      imageUrl: portraitUrl,
      portraitUrl,
      portraitAlt: "Hooded wayfarer in wool cloak.",
      imageWidth: 768,
      imageHeight: 1024,
      illustrationId: "npc-fantasy-traveller-01",
    };
    expect(
      GeneratorShareCreateSchema.safeParse({ ...valid, metadata }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        metadata,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-12-14T12:00:00Z",
      }).success,
    ).toBe(true);
  });

  it("rejects non-allowlisted imageUrl and portraitUrl on create", () => {
    for (const bad of [
      "https://example.org/portrait.webp",
      "https://codexcryptica.com/og-image.png",
      "http://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      "blob:https://codexcryptica.com/123",
      "data:image/webp;base64,AAAA",
      "/local/portrait.webp",
    ]) {
      expect(
        GeneratorShareCreateSchema.safeParse({
          ...valid,
          metadata: { ...valid.metadata, imageUrl: bad },
        }).success,
      ).toBe(false);
      expect(
        GeneratorShareCreateSchema.safeParse({
          ...valid,
          metadata: { ...valid.metadata, portraitUrl: bad },
        }).success,
      ).toBe(false);
    }

    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, portraitUrl: screenshotUrl },
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, imageWidth: 0, imageHeight: 5000 },
      }).success,
    ).toBe(false);
  });

  it("keeps reading legacy codexcryptica.com imageUrl snapshots while keeping portraitUrl strict", () => {
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-legacy-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
        metadata: {
          ...valid.metadata,
          imageUrl: "https://codexcryptica.com/og-image.png",
        },
      }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-legacy-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
        metadata: {
          ...valid.metadata,
          portraitUrl: "https://codexcryptica.com/og-image.png",
        },
      }).success,
    ).toBe(false);
  });
});
