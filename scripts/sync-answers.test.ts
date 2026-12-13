import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  findAnswerFiles,
  parseAnswerExport,
  syncAnswers,
  validateAnswerEntries,
  type AnswerExportInfo,
} from "./sync-answers";

describe("sync-answers", () => {
  describe("parseAnswerExport", () => {
    it("extracts export name and slug from valid answer page content", () => {
      const content = `
import type { AnswerConfigInput } from "../schema";

export const howToPlayRpg: AnswerConfigInput = {
  slug: "how-to-play-rpg",
  category: "getting-started",
  question: "How do you play an RPG?",
};
`;
      const parsed = parseAnswerExport("how-to-play-rpg.ts", content);
      expect(parsed).toEqual({
        fileName: "how-to-play-rpg.ts",
        exportName: "howToPlayRpg",
        slug: "how-to-play-rpg",
      });
    });

    it("returns null if export statement is missing", () => {
      const content = `const secret = 42;`;
      expect(parseAnswerExport("invalid.ts", content)).toBeNull();
    });

    it("returns null if slug is missing", () => {
      const content = `export const noSlug = { question: "Why?" };`;
      expect(parseAnswerExport("no-slug.ts", content)).toBeNull();
    });
  });

  describe("findAnswerFiles", () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "find-answers-test-"));
    });

    afterEach(() => {
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it("excludes index, metadata, related, tests, specs, and subdirectories", () => {
      fs.writeFileSync(path.join(tempDir, "index.ts"), "");
      fs.writeFileSync(path.join(tempDir, "metadata.ts"), "");
      fs.writeFileSync(path.join(tempDir, "related.ts"), "");
      fs.writeFileSync(path.join(tempDir, "alpha.test.ts"), "");
      fs.writeFileSync(path.join(tempDir, "alpha.spec.ts"), "");
      fs.mkdirSync(path.join(tempDir, "metadata"));
      fs.writeFileSync(path.join(tempDir, "metadata", "alpha.ts"), "");
      fs.writeFileSync(path.join(tempDir, "zeta.ts"), "");
      fs.writeFileSync(path.join(tempDir, "alpha.ts"), "");

      expect(findAnswerFiles(tempDir)).toEqual(["alpha.ts", "zeta.ts"]);
    });
  });

  describe("validateAnswerEntries", () => {
    it("throws when the file name does not match `<slug>.ts`", () => {
      const entries: AnswerExportInfo[] = [
        {
          fileName: "wrong-name.ts",
          exportName: "someAnswer",
          slug: "some-answer",
        },
      ];
      expect(() => validateAnswerEntries(entries)).toThrow(
        /file name must be "some-answer\.ts"/,
      );
    });

    it("throws on duplicate slugs", () => {
      const entries: AnswerExportInfo[] = [
        { fileName: "a.ts", exportName: "aAnswer", slug: "a" },
        { fileName: "b.ts", exportName: "bAnswer", slug: "a" },
      ];
      expect(() => validateAnswerEntries(entries)).toThrow(
        /Duplicate slug "a"/,
      );
    });

    it("throws on duplicate export names", () => {
      const entries: AnswerExportInfo[] = [
        { fileName: "a.ts", exportName: "sharedName", slug: "a" },
        { fileName: "b.ts", exportName: "sharedName", slug: "b" },
      ];
      expect(() => validateAnswerEntries(entries)).toThrow(
        /Duplicate export name "sharedName"/,
      );
    });

    it("does not throw for well-formed, unique entries", () => {
      const entries: AnswerExportInfo[] = [
        { fileName: "a.ts", exportName: "aAnswer", slug: "a" },
        { fileName: "b.ts", exportName: "bAnswer", slug: "b" },
      ];
      expect(() => validateAnswerEntries(entries)).not.toThrow();
    });
  });

  describe("syncAnswers validation", () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-answers-test-"));
    });

    afterEach(() => {
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it("validates answer pages without writing index.ts", () => {
      const sampleFile = path.join(tempDir, "first-answer.ts");
      fs.writeFileSync(
        sampleFile,
        `export const firstAnswer: AnswerConfigInput = { slug: "first-answer" };`,
        "utf-8",
      );

      const indexPath = path.join(tempDir, "index.ts");

      const res = syncAnswers(tempDir, indexPath);
      expect(res.changed).toBe(false);
      expect(res.count).toBe(1);
      expect(fs.existsSync(indexPath)).toBe(false);
    });

    it("throws instead of silently skipping an unparsable answer file", () => {
      fs.writeFileSync(
        path.join(tempDir, "broken-answer.ts"),
        `const notAnExport = { slug: "broken-answer" };`,
        "utf-8",
      );

      expect(() => syncAnswers(tempDir)).toThrow(
        /Could not parse answer export/,
      );
    });

    it("throws on duplicate slugs across two answer files", () => {
      fs.writeFileSync(
        path.join(tempDir, "answer-one.ts"),
        `export const answerOne: AnswerConfigInput = { slug: "answer-one" };`,
        "utf-8",
      );
      fs.writeFileSync(
        path.join(tempDir, "answer-two.ts"),
        `export const answerTwo: AnswerConfigInput = { slug: "answer-one" };`,
        "utf-8",
      );

      expect(() => syncAnswers(tempDir)).toThrow(/Duplicate slug "answer-one"/);
    });

    it("throws when a file name does not match its declared slug", () => {
      fs.writeFileSync(
        path.join(tempDir, "mismatched-name.ts"),
        `export const someAnswer: AnswerConfigInput = { slug: "different-slug" };`,
        "utf-8",
      );

      expect(() => syncAnswers(tempDir)).toThrow(
        /file name must be "different-slug\.ts"/,
      );
    });
  });
});
