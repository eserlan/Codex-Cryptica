import { describe, expect, it } from "vitest";
import { readAnswerSummaryField } from "./answer-summary-source.mjs";

describe("answer summary source reader", () => {
  it("reads literal fields from existing answer modules", () => {
    const source = `export const answer = {\n  question: "Where do I start?",\n};`;

    expect(readAnswerSummaryField(source, "question")).toBe(
      "Where do I start?",
    );
  });

  it("reads summary fields from the metadata module used by an answer", () => {
    const answerSource = `import metadata from "./metadata/example";\nexport const answer = {\n  question: metadata.summary.question,\n};`;
    const metadataSource = `const summary = {\n  question: "Where do I start?",\n};`;

    expect(
      readAnswerSummaryField(answerSource, "question", metadataSource),
    ).toBe("Where do I start?");
  });

  it("does not read a metadata field unless the answer references it", () => {
    const answerSource = `import metadata from "./metadata/example";\nexport const answer = {\n  question: "A different question?",\n};`;
    const metadataSource = `const summary = {\n  question: "Where do I start?",\n};`;

    expect(
      readAnswerSummaryField(answerSource, "shortAnswer", metadataSource),
    ).toBe("");
  });
});
