import { describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeContextBaseline } from "./adventure-context-baseline";
import { session } from "../packages/adventure-engine/tests/reducer-fixtures";

describe("offline frozen-context baseline", () => {
  it("writes a deterministic synthetic report without provider calls or invented token counts", async () => {
    const output = await mkdtemp(join(tmpdir(), "context-baseline-"));
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "navigator",
    );
    try {
      await writeContextBaseline(output, "luna-fast", true, {
        session: session(),
        phase: "opening",
        anchors: [],
        relevant: [],
      });
      const report = JSON.parse(
        await readFile(join(output, "context-baseline.json"), "utf8"),
      );
      expect(report.results).toHaveLength(15);
      const [fresh, continued] = report.results;
      expect(fresh).toMatchObject({
        name: "clarification",
        contextMode: "fresh",
        turns: 65,
      });
      expect(continued).toMatchObject({
        name: "clarification",
        contextMode: "continued",
        turns: 65,
        logicalInputChars: fresh.logicalInputChars,
      });
      expect(continued.inputChars).toBeLessThan(fresh.inputChars);
      expect(continued.systemInstructionChars).toBe(
        fresh.systemInstructionChars,
      );
      expect(report.results.at(-1)).toMatchObject({
        name: "ask-gm-capital",
        responseSchemaChars: 0,
      });
      expect(report.providerUsage).toContain("no provider calls");
      expect(JSON.stringify(report)).not.toContain("inputTokens");
    } finally {
      if (navigatorDescriptor)
        Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
      else Reflect.deleteProperty(globalThis, "navigator");
      await rm(output, { recursive: true, force: true });
    }
  });
});
