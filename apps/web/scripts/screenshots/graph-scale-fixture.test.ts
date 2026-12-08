import { describe, expect, it } from "vitest";
import {
  GRAPH_SCALE_SIZES,
  createClusteredCampaignEntities,
  summarizeClusteredCampaign,
} from "./graph-scale-fixture";

describe("graph-scale-fixture", () => {
  for (const size of GRAPH_SCALE_SIZES) {
    it(`generates deterministic clustered campaign topology for ${size} entities`, () => {
      const first = createClusteredCampaignEntities(size);
      const second = createClusteredCampaignEntities(size);
      expect(first).toEqual(second);

      const summary = summarizeClusteredCampaign(first);
      expect(summary.entityCount).toBe(size);
      expect(summary.clusterCount).toBeGreaterThanOrEqual(5);
      expect(summary.edgeCount).toBeGreaterThan(size * 2);
      // ~75% intra-cluster and ~25% bridge edges (allow +/- 5% tolerance)
      expect(summary.intraClusterRatio).toBeGreaterThanOrEqual(0.7);
      expect(summary.intraClusterRatio).toBeLessThanOrEqual(0.8);
      expect(summary.bridgeRatio).toBeGreaterThanOrEqual(0.2);
      expect(summary.bridgeRatio).toBeLessThanOrEqual(0.3);
      expect(first[summary.hubEntityId]).toBeDefined();

      // Verify realistic multi-word titles and non-empty relationship labels
      for (const entity of Object.values(first)) {
        expect(entity.title.trim().split(/\s+/).length).toBeGreaterThanOrEqual(
          2,
        );
        for (const conn of entity.connections) {
          expect(conn.target).not.toBe(entity.id);
          expect(first[conn.target]).toBeDefined();
          expect(conn.label.trim().length).toBeGreaterThan(0);
        }
      }
    });
  }

  it("returns zero ratios for an empty entity map", () => {
    const summary = summarizeClusteredCampaign({});
    expect(summary.entityCount).toBe(0);
    expect(summary.edgeCount).toBe(0);
    expect(summary.intraClusterRatio).toBe(0);
    expect(summary.bridgeRatio).toBe(0);
    expect(summary.hubEntityId).toBe("");
  });
});
