// Compatibility entry point for emergent thread operations.
export { MAX_EMERGENT_THREADS } from "./emergent-thread-collections";
export { isLowSignalThreadTitle } from "./emergent-thread-titles";
export { updateEmergentThreadsOnTurn } from "./emergent-thread-turn";
export { syncEmergentThreadsFromOoc } from "./emergent-thread-ooc";
export {
  setFocusedEmergentThread,
  updateEmergentThreadStatus,
  linkEmergentThreadToScenario,
} from "./emergent-thread-controls";
export { selectPursuedEmergentThread } from "./emergent-thread-selection";
export { projectPlayerEmergentThreads } from "./emergent-thread-projection";
