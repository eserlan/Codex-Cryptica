import type {
  AdventureSession,
  CommittedAdventureTurn,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { createTextGuardFromMatchers } from "./solo-player-text.js";

export function playerSession(): AdventureSession {
  return initialSession({
    vaultId: "vault-projection",
    title: "Harbor",
    premise: "Find the bell.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Courier",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "session-projection",
  });
}

export function playerTurn(sequence = 1): CommittedAdventureTurn {
  return {
    id: `turn-${sequence}`,
    inputId: `input-${sequence}`,
    sequence,
    playerAction: "Look around",
    narration: "The quay is quiet.",
    committedAt: "2026-12-20T05:00:00.000Z",
    suggestedActions: ["Wait"],
  } as CommittedAdventureTurn;
}

export function playerGuard() {
  return createTextGuardFromMatchers(null, (text) => text.includes("Hidden"));
}
