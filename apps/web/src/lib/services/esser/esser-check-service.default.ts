import { diceEngine, diceParser } from "dice-engine";
import { diceHistory } from "#lib/stores/dice-history.svelte.js";
import { mapSession } from "#lib/stores/map-session.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { EsserCheckService } from "./esser-check-service";

/** The app's ESSER check service, wired to the real dice and VTT feed. */
export const esserCheckService = new EsserCheckService({
  rollD20: () => diceEngine.execute(diceParser.parse("1d20")),
  recordRoll: (result, label) =>
    diceHistory.addResult(result, "modal", { label }),
  vttEnabled: () => mapSession.vttEnabled,
  sendToVtt: (message, result) =>
    mapSession.sendResolvedRollMessage(message, result),
  notify: (message) => notificationStore.notify(message, "info"),
});
