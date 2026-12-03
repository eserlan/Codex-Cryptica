import { diceEngine, diceParser, type RollResult } from "dice-engine";
import { diceHistory } from "#lib/stores/dice-history.svelte.js";
import { mapSession } from "#lib/stores/map-session.svelte.js";

export interface RollDiceDeps {
  history: Pick<typeof diceHistory, "addResult">;
  session: Pick<typeof mapSession, "vttEnabled" | "sendResolvedRollMessage">;
}

/**
 * A quick roll that behaves like one made in Play Tools: it joins the shared
 * history (and so a running journal) and reaches session chat in VTT mode.
 * Throws on a formula that cannot be read, before anything is recorded.
 */
export function rollDice(
  formula: string,
  deps: RollDiceDeps = { history: diceHistory, session: mapSession },
): RollResult {
  const result = diceEngine.execute(diceParser.parse(formula));
  // The result is already known, so a failed save must not hide it.
  void deps.history
    .addResult(result, "modal", { label: "Quick roll" })
    .catch((error) => console.warn("Could not save the roll", error));
  if (deps.session.vttEnabled) {
    deps.session.sendResolvedRollMessage(formula, result);
  }
  return result;
}
