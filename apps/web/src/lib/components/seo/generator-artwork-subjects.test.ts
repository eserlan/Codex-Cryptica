import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { it, expect } from "vitest";
import { generatorDemand } from "@codex/adventure-artwork-engine";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { GENERATOR_SLUGS } from "./generator-slugs";
import { captureGenerator } from "./generator-artwork-subjects";
import {
  isStreamableSlug,
  showsStagedProgress,
} from "./generator-page-generation";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
const forms = {
  npc: { theme: "Cyberpunk / Corporate", role: "Bartender" },
  dndNpc: { role: "Guard" },
  settlement: { genre: "Fantasy", size: "Village" },
  creature: { genre: "Classic Fantasy", category: "Natural Beast" },
  socialHub: { genre: "Fantasy", venueType: "Inn" },
  ship: { genre: "Sci-Fi" },
  dungeon: { genre: "Fantasy", purpose: "Temple & Shrine" },
  villain: { archetype: "Guard" },
  oneShot: { genre: "Fantasy" },
  business: { genre: "Fantasy" },
};
const result = {
  title: "Secret",
  content: "secret",
  labels: [],
  business: { identity: { type: "Inn" }, leadership: { role: "owner" } },
  oneShot: { npcs: [{ role: "Guard" }, { role: "Guard" }] },
} as unknown as GeneratorOutput;
it("audits every route against its live completion path and exercises every adapter", async () => {
  const matrix = readFileSync(
    new NodeURL(
      "../../../../../../docs/adventure-artwork-generators.md",
      import.meta.url,
    ),
    "utf8",
  );
  const rows = matrix
    .split("\n")
    .filter((l) => /^\| [a-z]/.test(l))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  expect(rows.map((r) => r[1])).toEqual([...GENERATOR_SLUGS]);
  const ready = await readyArtworkCatalogue([]);
  for (const [index, slug] of GENERATOR_SLUGS.entries()) {
    const row = rows[index];
    if (slug === "random") {
      expect(row[4]).toBe("Skip");
      continue;
    }
    expect(row[3]).toBe(
      showsStagedProgress(slug)
        ? "Staged"
        : isStreamableSlug(slug)
          ? "Streaming"
          : "Final",
    );
    const project = captureGenerator(slug, forms, "Fantasy");
    expect(row[4], slug).toBe(project ? "Assess" : "Skip");
    if (!project) continue;
    expect(project({ ...result, content: "" })).toBeUndefined();
    const batch = project(result)!;
    const observations = generatorDemand(ready, batch.genre, batch.subjects);
    expect(observations, slug).toHaveLength(1);
    expect(JSON.stringify(observations)).not.toContain("Secret");
  }
});
it("captures semantic options before the form changes and excludes absent structured cast", () => {
  const input = { ...forms, npc: { ...forms.npc } };
  const project = captureGenerator("npc", input, "Sci-Fi")!;
  input.npc.theme = "Modern";
  expect(project(result)?.genre).toBe("Cyberpunk / Corporate");
  expect(
    captureGenerator("one-shot-adventure-generator", forms, "Fantasy")!({
      ...result,
      oneShot: undefined,
    })?.subjects,
  ).toEqual([]);
});
it("uses the model's visual cues for the portrait and reviewed demand only", async () => {
  const ready = await readyArtworkCatalogue(seedArtwork);
  const input = { ...forms, dndNpc: { role: "Noble", race: "Human" } };
  const observe = (visualCues?: string[]) => {
    const batch = captureGenerator("dnd-npc", input, "Fantasy")!({
      ...result,
      title: "Lady Vess",
      labels: ["noble"],
      visualCues,
    })!;
    expect(batch.subjects[0]!.display?.subject.labels).toEqual(
      expect.arrayContaining(visualCues ?? []),
    );
    return generatorDemand(ready, batch.genre, batch.subjects)[0]!;
  };
  const female = observe(["female", "elderly", "silver-haired", "Vess"]);
  expect(female.demographicCues).toEqual(
    expect.arrayContaining(["female", "aged"]),
  );
  // Words outside the reviewed vocabulary, such as names, never leave the page.
  expect(JSON.stringify(female)).not.toMatch(/vess|silver/i);
  expect(observe().demographicCues).toEqual([]);
});
