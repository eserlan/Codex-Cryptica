import { describe, expect, it } from "vitest";
import * as publicApi from "./staged-conversion.js";
import * as prompts from "./staged-prompts.js";
import * as assembly from "./staged-assembly.js";
import * as checking from "./staged-chunk-check.js";
import * as reconciliation from "./staged-reconciliation.js";
import * as examples from "./staged-examples.js";
import type { CheckpointManifest } from "./checkpoint-manifest.js";

const modules = { prompts, assembly, checking, reconciliation, examples };
for (const [name, exports] of Object.entries(modules)) {
  describe(`${name} public compatibility`, () => {
    it("preserves every extracted export at the original path", () => {
      for (const [key, value] of Object.entries(exports)) {
        expect(publicApi[key as keyof typeof publicApi]).toBe(value);
      }
    });
  });
}

describe("checkpoint manifest contract and examples", () => {
  const manifest: CheckpointManifest = JSON.parse(
    examples.STAGED_MANIFEST_EXAMPLE,
  );

  it("provides a reconcilable partial checkpoint example", () => {
    expect(reconciliation.reconcileManifests([manifest]).ok).toBe(true);
  });

  it("rejects an example with missing source metadata", () => {
    expect(
      reconciliation.reconcileManifests([{ ...manifest, source: null }]).ok,
    ).toBe(false);
  });
});
