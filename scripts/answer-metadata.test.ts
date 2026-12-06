import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AnswerConfigSchema,
  type AnswerConfig,
  type AnswerSummary,
} from "../apps/web/src/lib/content/answers/schema";
import { writeAnswerMetadata } from "./answer-metadata";
import { syncAnswerMetadata } from "./sync-answers";

function answer(overrides: Partial<AnswerConfig> = {}): AnswerConfig {
  return AnswerConfigSchema.parse({
    slug: "first-answer",
    question: "Where do I start?",
    kind: "how-to",
    shortAnswer: "Start with one scene.",
    category: "getting-started",
    publishedAt: "2026-10-01",
    sections: [{ kind: "prose", paragraphs: ["Full article body."] }],
    seo: { title: "First answer", description: "A first scene." },
    ...overrides,
  });
}

describe("answer metadata generation", () => {
  let directory: string;
  let metadataPath: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "answer-metadata-"));
    metadataPath = path.join(directory, "metadata.ts");
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("composes shared summaries by category in the original slug order", async () => {
    const answers = {
      "zeta-answer": answer({ slug: "zeta-answer" }),
      "alpha-answer": answer({
        slug: "alpha-answer",
        category: "worldbuilding",
      }),
    };

    expect(await writeAnswerMetadata(answers, metadataPath)).toEqual({
      changed: true,
      count: 2,
    });
    const { answerSummaries } = (await import(metadataPath)) as {
      answerSummaries: Record<string, AnswerSummary>;
    };
    expect(Object.keys(answerSummaries)).toEqual([
      "alpha-answer",
      "zeta-answer",
    ]);
    expect(answerSummaries["alpha-answer"].category).toBe("worldbuilding");
    const { default: summaries } = await import(
      path.join(directory, "metadata/categories/getting-started.ts")
    );
    expect(summaries.map((entry: AnswerSummary) => entry.slug)).toEqual([
      "zeta-answer",
    ]);
    expect(fs.readFileSync(metadataPath, "utf8")).not.toContain(
      "Full article body.",
    );
  });

  it("keeps optional discovery and canonical data without full article SEO", async () => {
    const entry = answer({
      discovery: {
        parentCluster: "getting-started",
        primaryIntent: "prepare a first scene",
        uniqueValue: "One practical scene.",
        userJob: "create",
      },
      seo: {
        title: "Full article title",
        description: "A first scene.",
        canonical: "/answers/custom-scene",
        image: "https://assets.codexcryptica.com/example.jpg",
      },
    });
    await writeAnswerMetadata({ [entry.slug]: entry }, metadataPath);
    const {
      default: { summary },
    } = await import(path.join(directory, "metadata/first-answer.ts"));

    expect(summary.discovery).toEqual(entry.discovery);
    expect(summary.labels).toEqual([]);
    expect(summary.seo).toEqual({
      description: entry.seo.description,
      canonical: entry.seo.canonical,
    });
    expect(summary).not.toHaveProperty("sections");
    expect(summary.seo).not.toHaveProperty("title");
    expect(summary.seo).not.toHaveProperty("image");
  });

  it("omits absent optional fields and does not rewrite formatted output", async () => {
    const entry = answer();
    const entries = { [entry.slug]: entry };
    await writeAnswerMetadata(entries, metadataPath);
    const summaryPath = path.join(directory, "metadata/first-answer.ts");
    const {
      default: { summary },
    } = await import(summaryPath);
    const originalMtime = fs.statSync(summaryPath).mtimeMs;

    expect(summary).not.toHaveProperty("discovery");
    expect(summary.seo).not.toHaveProperty("canonical");
    expect(await writeAnswerMetadata(entries, metadataPath)).toEqual({
      changed: false,
      count: 1,
    });
    expect(fs.statSync(summaryPath).mtimeMs).toBe(originalMtime);

    fs.writeFileSync(summaryPath, "// stale summary\n");
    expect(await writeAnswerMetadata(entries, metadataPath)).toEqual({
      changed: true,
      count: 1,
    });
    expect(fs.readFileSync(summaryPath, "utf8")).toContain(entry.question);
  });

  it("supports an empty library", async () => {
    await writeAnswerMetadata({}, metadataPath);
    const { answerSummaries } = await import(metadataPath);
    expect(answerSummaries).toEqual({});
    expect(await writeAnswerMetadata({}, metadataPath)).toEqual({
      changed: false,
      count: 0,
    });
  });

  it("removes metadata for deleted answers while preserving unowned files", async () => {
    const first = answer();
    const second = answer({ slug: "second-answer", category: "worldbuilding" });
    await writeAnswerMetadata(
      { [first.slug]: first, [second.slug]: second },
      metadataPath,
    );
    const notesPath = path.join(directory, "metadata/notes.ts");
    const testPath = path.join(directory, "metadata/catalogue.test.ts");
    fs.writeFileSync(notesPath, "// Handwritten notes\n");
    fs.writeFileSync(
      testPath,
      "// Shared listing and discovery metadata test\n",
    );

    expect(
      await writeAnswerMetadata({ [first.slug]: first }, metadataPath),
    ).toEqual({
      changed: true,
      count: 1,
    });
    expect(
      fs.existsSync(path.join(directory, "metadata/second-answer.ts")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(directory, "metadata/categories/worldbuilding.ts"),
      ),
    ).toBe(false);
    expect(fs.readFileSync(notesPath, "utf8")).toBe("// Handwritten notes\n");
    expect(fs.existsSync(testPath)).toBe(true);

    await writeAnswerMetadata({}, metadataPath);
    expect(
      fs.existsSync(path.join(directory, "metadata/first-answer.ts")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(directory, "metadata/categories/getting-started.ts"),
      ),
    ).toBe(false);
    expect(await writeAnswerMetadata({}, metadataPath)).toEqual({
      changed: false,
      count: 0,
    });
  });

  it("keeps syncAnswerMetadata's custom index and destination API", async () => {
    metadataPath = path.join(directory, "listing.ts");
    const input = {
      ...answer(),
      discovery: { parentCluster: "getting-started" },
    };
    const entry = AnswerConfigSchema.parse(input);
    const indexPath = path.join(directory, "index.ts");
    fs.writeFileSync(
      indexPath,
      `export const answers = ${JSON.stringify({ [entry.slug]: entry })};`,
    );
    fs.writeFileSync(
      path.join(directory, "first-answer.ts"),
      `export const firstAnswer = ${JSON.stringify(input).replace('"slug":', "slug:")};`,
    );
    fs.writeFileSync(
      path.join(directory, "utility.ts"),
      "export const value = 1;",
    );
    expect(await syncAnswerMetadata(indexPath, metadataPath)).toEqual({
      changed: true,
      count: 1,
    });
    const {
      default: { summary, discovery },
    } = await import(path.join(directory, "listing/first-answer.ts"));
    expect(discovery).toEqual(input.discovery);
    expect(discovery).not.toHaveProperty("userJob");
    expect(summary.discovery).toEqual(entry.discovery);
    expect(await syncAnswerMetadata(indexPath, metadataPath)).toEqual({
      changed: false,
      count: 1,
    });
  });

  it("preserves the previous registry if a summary cannot be written", async () => {
    fs.writeFileSync(metadataPath, "// previous registry\n");
    fs.writeFileSync(path.join(directory, "metadata"), "blocked");
    await expect(
      writeAnswerMetadata({ first: answer() }, metadataPath),
    ).rejects.toThrow();
    expect(fs.readFileSync(metadataPath, "utf8")).toBe(
      "// previous registry\n",
    );
  });
});
