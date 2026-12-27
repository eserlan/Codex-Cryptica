import type { OracleShellUiState } from "./shell-state.svelte";
import type { IOracleStore } from "./types";

export class OracleUiManager {
  private _isOpen = $state(false);
  private _isModal = $state(false);
  _thinkingCount = $state(0);
  visualizingEntityId = $state<string | null>(null);
  visualizingMessageId = $state<string | null>(null);
  /** A question a solo shortcut has prefilled; the chat takes it once. */
  private _pendingPrompt = $state<string | null>(null);

  constructor(
    private store: IOracleStore,
    private shellState?: OracleShellUiState,
  ) {}

  get isOpen() {
    return this.shellState ? this.shellState.isOpen : this._isOpen;
  }
  set isOpen(value: boolean) {
    if (this.shellState) {
      this.shellState.isOpen = value;
    } else {
      this._isOpen = value;
    }
  }

  get isModal() {
    return this.shellState ? this.shellState.isModal : this._isModal;
  }
  set isModal(value: boolean) {
    if (this.shellState) {
      this.shellState.isModal = value;
    } else {
      this._isModal = value;
    }
  }

  get pendingPrompt() {
    return this.shellState
      ? this.shellState.pendingPrompt
      : this._pendingPrompt;
  }
  set pendingPrompt(value: string | null) {
    if (this.shellState) {
      this.shellState.pendingPrompt = value;
    } else {
      this._pendingPrompt = value;
    }
  }

  get isThinking() {
    return this._thinkingCount > 0;
  }

  updateThinking(delta: number) {
    this._thinkingCount = Math.max(0, this._thinkingCount + delta);
  }

  toggle() {
    this.isOpen = !this.isOpen;
    if (this.isOpen) {
      void this.store.init();
    }
  }

  toggleModal() {
    this.isModal = !this.isModal;
    if (!this.isOpen) {
      this.open(this.isModal);
    }
  }

  open(modal = false) {
    this.isOpen = true;
    this.isModal = modal;
    void this.store.init();
  }

  close() {
    this.isOpen = false;
    this.isModal = false;
  }

  /** Prefills the chat input. Empty text clears it. Nothing is sent. */
  setPendingPrompt(text: string) {
    const trimmed = text.trim();
    this.pendingPrompt = trimmed.length > 0 ? trimmed : null;
  }

  /** Returns the pending prompt and clears it, so the chat takes it once. */
  takePendingPrompt(): string | null {
    const prompt = this.pendingPrompt;
    this.pendingPrompt = null;
    return prompt;
  }

  isVisualizingEntity(entityId: string | null | undefined) {
    return Boolean(entityId && this.visualizingEntityId === entityId);
  }

  isVisualizingMessage(messageId: string | null | undefined) {
    return Boolean(messageId && this.visualizingMessageId === messageId);
  }
}
