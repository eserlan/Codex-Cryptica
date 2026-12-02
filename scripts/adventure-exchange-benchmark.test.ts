import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { session } from "../packages/adventure-engine/tests/reducer-fixtures";
import { writeExchangeBenchmark } from "./adventure-exchange-benchmark";

test("offline report measures actual fresh, continued, reconstructed and OOC requests without claiming token savings", async () => {
  const output = await mkdtemp(join(tmpdir(), "exchange-benchmark-"));
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "navigator",
  );
  try {
    await writeExchangeBenchmark(output, "luna-fast", true, {
      session: session(),
      phase: "opening",
      anchors: [],
      relevant: [],
    });
    const report = JSON.parse(
      await readFile(join(output, "exchange-benchmark.json"), "utf8"),
    );
    expect(report.providerUsage).toBeNull();
    expect(report.adoption).toBe("not-proven");
    expect(report.results).toHaveLength(19);
    expect(report.results.map((row: { mode: string }) => row.mode)).toContain(
      "reconstructed",
    );
    expect(report.results.map((row: { mode: string }) => row.mode)).toContain(
      "reset",
    );
    expect(report.results.map((row: { mode: string }) => row.mode)).toContain(
      "changed-delta",
    );
    for (const row of report.results) {
      expect(row.arms.map((arm: { arm: string }) => arm.arm)).toEqual([
        "baseline",
        "compact-json",
        "markdown",
        "sparse-output",
      ]);
      expect(
        row.arms.every(
          (arm: { projectionEquivalent: boolean }) => arm.projectionEquivalent,
        ),
      ).toBe(true);
      expect(row.arms[3].inputChars).toBe(row.arms[0].inputChars);
    }
    const ooc = report.results.find(
      (row: { name: string }) => row.name === "ask-gm-capital",
    );
    expect(ooc.arms[3].syntheticResponseChars).toBe(
      ooc.arms[0].syntheticResponseChars,
    );
  } finally {
    if (navigatorDescriptor)
      Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else Reflect.deleteProperty(globalThis, "navigator");
    await rm(output, { recursive: true, force: true });
  }
});
