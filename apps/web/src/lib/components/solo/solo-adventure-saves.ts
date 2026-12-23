// Compatibility entry point for solo adventure save APIs.
export {
  SOLO_SAVE_INDEX_KEY,
  SOLO_LIBRARY_PAGE_SIZE,
  SOLO_VAULT_ENTRY_LIMIT,
  SOLO_LIBRARY_VAULT_PROBE_BUDGET,
  SoloSaveError,
} from "./solo-save-model.js";
export type {
  SoloSavedAdventureItem,
  SoloLibraryCursor,
  // Compatibility export: preserve the existing public API.
  // fallow-ignore-next-line unused-type
  SoloLibraryListing,
  // Compatibility export: preserve the existing public API.
  // fallow-ignore-next-line unused-type
  SoloDurableIndexPort,
  // Compatibility export: preserve the existing public API.
  // fallow-ignore-next-line unused-type
  SoloAdventureSaveStoreDeps,
} from "./solo-save-model.js";
export { SoloAdventureSaveStore } from "./solo-save-store.js";
export { downloadSoloBackupFile } from "./solo-save-backup.js";
export { formatSoloLastPlayed } from "./solo-save-display.js";
