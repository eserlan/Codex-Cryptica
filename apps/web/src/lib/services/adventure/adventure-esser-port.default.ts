import { ESSER_SYSTEM_ID } from "schema";
import { systemProfileStore } from "#lib/stores/system-profile.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import {
  createAdventureEsserPort,
  type AdventureEsserPort,
} from "./adventure-esser-port";

/**
 * The app's ESSER adventure port. The check service pulls in dice history and
 * the VTT feed, so it loads only when a check is actually rolled.
 */
export const defaultAdventureEsserPort: AdventureEsserPort =
  createAdventureEsserPort({
    isActive: () => systemProfileStore.activeProfile.id === ESSER_SYSTEM_ID,
    getPlayerEntity: (session) =>
      session.playerCharacter.kind === "canonical"
        ? vault.entities[session.playerCharacter.recordId]
        : undefined,
    writeSheet: async (entityId, statSheet) => {
      // updateEntity resolves false when the record is missing or rejected.
      const saved = await vault.updateEntity(entityId, { statSheet });
      if (saved === false)
        throw new Error("The character sheet was not saved.");
    },
    runCheck: async (request, options) => {
      const { esserCheckService } =
        await import("#lib/services/esser/esser-check-service.default.js");
      return esserCheckService.run(request, options);
    },
  });
