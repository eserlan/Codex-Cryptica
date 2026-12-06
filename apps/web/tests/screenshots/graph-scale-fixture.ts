import type { Page } from "@playwright/test";
import {
  createClusteredCampaignEntities,
  summarizeClusteredCampaign,
  type CampaignTopologySummary,
  type GraphScaleSize,
} from "../../scripts/screenshots/graph-scale-fixture";

export {
  GRAPH_SCALE_SIZES,
  type CampaignTopologySummary,
  type GraphScaleSize,
} from "../../scripts/screenshots/graph-scale-fixture";

export async function installClusteredCampaignFixture(
  page: Page,
  size: GraphScaleSize,
): Promise<CampaignTopologySummary> {
  const entities = createClusteredCampaignEntities(size);
  const summary = summarizeClusteredCampaign(entities);
  await page.evaluate(async (fixture) => {
    const win = window as any;
    const vault = win.vault;
    if (!vault?.entityStore) {
      throw new Error("Vault entityStore hook unavailable");
    }
    vault.status = "loading";
    vault.entityStore.entities = fixture;
    vault.entityStore.initializeInboundConnections();
    vault.entityStore.rebuildIndexes();
    vault.selectedEntityId = null;
    vault.isInitialized = true;
    vault.status = "idle";
    const ctrl = win.graphViewController;
    ctrl?.syncElements();
    ctrl?.syncRenderHints();
    const vaultId = vault.activeVaultId;
    if (!vaultId) return;
    await vault.persistToIndexedDB(vaultId);
    const cacheEntries = Object.values(fixture).map((entity: any) => ({
      path: `${vaultId}:entities/${entity.id}.md`,
      lastModified: entity.modifiedAt,
      entity,
    }));
    await win.cacheService?.bulkSet(cacheEntries);
  }, entities);
  return summary;
}
