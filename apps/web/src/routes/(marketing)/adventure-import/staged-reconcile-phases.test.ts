import { describe, expect, it } from "vitest";
import { STAGED_MANIFEST_EXAMPLE } from "./staged-examples.js";
import {
  reconcileManifests,
  STAGED_RECONCILE_FUNCTION,
} from "./staged-reconciliation.js";
import { RECONCILE_SHAPE_SOURCE } from "./staged-reconcile-shape.js";
import { RECONCILE_SECTIONS_SOURCE } from "./staged-reconcile-sections.js";
import { RECONCILE_SHARED_IDS_SOURCE } from "./staged-reconcile-shared-ids.js";
import { RECONCILE_COVERAGE_SOURCE } from "./staged-reconcile-coverage.js";
import { RECONCILE_PROGRESS_SOURCE } from "./staged-reconcile-progress.js";
import type { CheckpointManifest } from "./checkpoint-manifest.js";

const cases: Array<{
  name: string;
  source: string;
  invalidate: (manifest: CheckpointManifest) => unknown;
  diagnostic: string;
}> = [
  {
    name: "shape",
    source: RECONCILE_SHAPE_SOURCE,
    invalidate: (m) => ({ ...m, source: null }),
    diagnostic: "source must be an object",
  },
  {
    name: "sections",
    source: RECONCILE_SECTIONS_SOURCE,
    invalidate: (m) => ({ ...m, sections: [...m.sections, m.sections[0]] }),
    diagnostic: "duplicate section key",
  },
  {
    name: "shared ownership",
    source: RECONCILE_SHARED_IDS_SOURCE,
    invalidate: (m) => ({
      ...m,
      sharedIds: [{ id: "missing", collection: "actors", owner: "unknown" }],
    }),
    diagnostic: "unknown owner section",
  },
  {
    name: "coverage",
    source: RECONCILE_COVERAGE_SOURCE,
    invalidate: (m) => ({
      ...m,
      source: { ...m.source, pageCount: m.source.pageCount! + 1 },
    }),
    diagnostic: "uncovered page gap",
  },
  {
    name: "progress",
    source: RECONCILE_PROGRESS_SOURCE,
    invalidate: (m) => ({ ...m, pending: [{}] }),
    diagnostic: "must have id, referencedBy and expectedIn",
  },
];

for (const { name, source, invalidate, diagnostic } of cases) {
  describe(`reconciliation ${name} phase`, () => {
    it("embeds the phase in the standalone script and accepts valid input without mutation", () => {
      const manifest: CheckpointManifest = JSON.parse(STAGED_MANIFEST_EXAMPLE);
      const before = structuredClone(manifest);
      expect(STAGED_RECONCILE_FUNCTION).toContain(source);
      expect(reconcileManifests([manifest]).ok).toBe(true);
      expect(manifest).toEqual(before);
    });

    it("reports its invalid input through the public reconciler", () => {
      const manifest: CheckpointManifest = JSON.parse(STAGED_MANIFEST_EXAMPLE);
      const result = reconcileManifests([invalidate(manifest)]);
      expect(result.ok).toBe(false);
      expect(result.manifest).toBeNull();
      expect(result.errors.join("\n")).toContain(diagnostic);
    });
  });
}
