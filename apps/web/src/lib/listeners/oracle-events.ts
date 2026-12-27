import { appEventBus } from "@codex/events";
import type { ORACLE_EVENTS as OracleEventsMap } from "@codex/oracle-engine";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { debugStore } from "#lib/stores/debug.svelte.js";

const ORACLE_EVENTS = {
  UNDO_PERFORMED: "ORACLE:UNDO_PERFORMED",
  COMMAND_STARTED: "ORACLE:COMMAND_STARTED",
  COMMAND_COMPLETED: "ORACLE:COMMAND_COMPLETED",
  COMMAND_FAILED: "ORACLE:COMMAND_FAILED",
  ENTITY_DISCOVERED: "ORACLE:ENTITY_DISCOVERED",
  ENTITY_CREATED: "ORACLE:ENTITY_CREATED",
} as const satisfies typeof OracleEventsMap;

/**
 * Initializes global event listeners for Oracle actions.
 * Maps engine events to UI side effects like notifications.
 * Returns an unsubscription function.
 */
export function initOracleEventListeners(): () => void {
  const unsubs: (() => void)[] = [];

  // Listen for command failures
  unsubs.push(
    appEventBus.subscribe(ORACLE_EVENTS.COMMAND_FAILED, (event) => {
      const { error, intent } = event.payload;
      console.error(`[Oracle] Command failed (${intent.type}):`, error);
      notificationStore.notify(
        error.startsWith("❌") ? error : `❌ ${error}`,
        "error",
      );
    }),
  );

  // Listen for command completion
  unsubs.push(
    appEventBus.subscribe(ORACLE_EVENTS.COMMAND_COMPLETED, (event) => {
      const { intent } = event.payload;
      debugStore.log(`[Oracle] Command completed: ${intent.type}`);
    }),
  );

  // Listen for entity creation
  unsubs.push(
    appEventBus.subscribe(ORACLE_EVENTS.ENTITY_CREATED, (event) => {
      const { title } = event.payload;
      notificationStore.notify(`✨ Created: ${title}`, "success");
    }),
  );

  // Listen for discoveries
  unsubs.push(
    appEventBus.subscribe(ORACLE_EVENTS.ENTITY_DISCOVERED, (event) => {
      const { proposal } = event.payload;
      debugStore.log(`[Oracle] Entity discovered: ${proposal.title}`);
    }),
  );

  return () => {
    unsubs.forEach((unsub) => unsub());
  };
}
