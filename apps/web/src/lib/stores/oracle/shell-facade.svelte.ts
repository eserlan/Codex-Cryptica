import type { OracleStore } from "../oracle.svelte";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import {
  OracleShellState,
  oracleShellState,
  type OracleShellUiState,
} from "./shell-state.svelte";

export type { OracleShellUiState };

export interface OracleShellDeps {
  loadOracleModule?: () => Promise<OracleStore>;
  notify?: (message: string, type: "success" | "info" | "error") => void;
  state?: OracleShellState;
}

const defaultLoadOracleModule = async (): Promise<OracleStore> => {
  const mod = await import("../oracle.svelte.js");
  return mod.oracle;
};

/**
 * Dependency-free reactive entry seam for the Lore Oracle. Holds UI visibility
 * and prefill state synchronously so the `(app)` shell does not statically
 * bundle `oracle.svelte.ts` or `@codex/oracle-engine`.
 */
export class OracleShellFacade implements OracleShellUiState {
  private readonly state: OracleShellState;
  private oracleInstance: OracleStore | null = null;
  private loadingPromise: Promise<OracleStore> | null = null;
  private loadGeneration = 0;
  private readonly loadOracleModule: () => Promise<OracleStore>;
  private readonly notify: (
    message: string,
    type: "success" | "info" | "error",
  ) => void;

  constructor(deps: OracleShellDeps = {}) {
    this.state = deps.state ?? new OracleShellState();
    this.loadOracleModule = deps.loadOracleModule ?? defaultLoadOracleModule;
    this.notify =
      deps.notify ??
      ((message, type) => notificationStore.notify(message, type));
  }

  get isOpen() {
    return this.state.isOpen;
  }
  set isOpen(value: boolean) {
    this.state.isOpen = value;
  }

  get isModal() {
    return this.state.isModal;
  }
  set isModal(value: boolean) {
    this.state.isModal = value;
  }

  get pendingPrompt() {
    return this.state.pendingPrompt;
  }
  set pendingPrompt(value: string | null) {
    this.state.pendingPrompt = value;
  }

  get loadError() {
    return this.state.loadError;
  }
  set loadError(value: string | null) {
    this.state.loadError = value;
  }

  get isLoadingOracle() {
    return this.state.isLoadingOracle;
  }
  set isLoadingOracle(value: boolean) {
    this.state.isLoadingOracle = value;
  }

  getLoadedOracle(): OracleStore | null {
    return this.oracleInstance;
  }

  resetForTests(): void {
    this.loadGeneration += 1;
    this.oracleInstance = null;
    this.loadingPromise = null;
    this.isLoadingOracle = false;
    this.loadError = null;
    this.isOpen = false;
    this.isModal = false;
    this.pendingPrompt = null;
  }

  loadOracle(): Promise<OracleStore> {
    if (this.oracleInstance) {
      this.loadError = null;
      return Promise.resolve(this.oracleInstance);
    }

    if (!this.loadingPromise) {
      const generation = this.loadGeneration;
      this.loadError = null;
      this.isLoadingOracle = true;

      const pending: Promise<OracleStore> = Promise.resolve()
        .then(() => this.loadOracleModule())
        .then((instance) => {
          if (this.loadGeneration !== generation) {
            throw new Error("Oracle load was superseded");
          }
          if (!instance) {
            throw new Error("Oracle store failed to initialize");
          }
          this.oracleInstance = instance;
          this.isLoadingOracle = false;
          this.loadError = null;
          return instance;
        })
        .catch((error: unknown) => {
          if (this.loadingPromise === pending) {
            this.loadingPromise = null;
          }
          if (this.loadGeneration === generation) {
            this.isLoadingOracle = false;
            this.loadError =
              error instanceof Error
                ? error.message
                : "Could not load Lore Oracle.";
            this.notify(
              "Could not load Lore Oracle. Please try again.",
              "error",
            );
          }
          throw error;
        });

      this.loadingPromise = pending;
    }

    return this.loadingPromise;
  }

  open(modal = false): void {
    this.isOpen = true;
    this.isModal = modal;
    void this.loadOracle()
      .then((instance) => instance.init())
      .catch(() => {});
  }

  close(): void {
    this.isOpen = false;
    this.isModal = false;
  }

  toggle(): void {
    this.isOpen = !this.isOpen;
    if (this.isOpen) {
      void this.loadOracle()
        .then((instance) => instance.init())
        .catch(() => {});
    }
  }

  toggleModal(): void {
    this.isModal = !this.isModal;
    if (!this.isOpen) {
      this.open(this.isModal);
    }
  }

  setPendingPrompt(text: string): void {
    const trimmed = text.trim();
    this.pendingPrompt = trimmed.length > 0 ? trimmed : null;
  }

  takePendingPrompt(): string | null {
    const prompt = this.pendingPrompt;
    this.pendingPrompt = null;
    return prompt;
  }

  async undo(): Promise<void> {
    try {
      const instance = await this.loadOracle();
      await instance.undo();
    } catch {
      // loadOracle surfaces the failure notification and clears the cached promise for retry.
    }
  }
}

const ORACLE_SHELL_KEY = "__codex_oracle_shell_instance__";
export const oracleShell: OracleShellFacade =
  (globalThis as any)[ORACLE_SHELL_KEY] ??
  ((globalThis as any)[ORACLE_SHELL_KEY] = new OracleShellFacade({
    state: oracleShellState,
  }));
