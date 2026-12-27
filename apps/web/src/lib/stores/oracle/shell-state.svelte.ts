export interface OracleShellUiState {
  isOpen: boolean;
  isModal: boolean;
  pendingPrompt: string | null;
}

/**
 * Shared reactive UI state slot for the Lore Oracle shell seam. Kept free of
 * store imports so `oracle.svelte.ts` and `shell-facade.svelte.ts` can both
 * reference it without forming a module cycle.
 */
export class OracleShellState implements OracleShellUiState {
  isOpen = $state(false);
  isModal = $state(false);
  pendingPrompt = $state<string | null>(null);
  loadError = $state<string | null>(null);
  isLoadingOracle = $state(false);
}

const ORACLE_SHELL_STATE_KEY = "__codex_oracle_shell_state__";
export const oracleShellState: OracleShellState =
  (globalThis as any)[ORACLE_SHELL_STATE_KEY] ??
  ((globalThis as any)[ORACLE_SHELL_STATE_KEY] = new OracleShellState());
