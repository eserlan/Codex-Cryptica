import { CHAT_BRIDGE_BACKGROUND_CHOICE_KEY } from "#lib/config/chat-bridge.js";
import { type BackgroundFailure } from "#lib/services/chat-bridge-background.js";
import { type BridgeState, type SavedShare } from "chat-bridge-engine";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
interface BackgroundHost {
  share: () => SavedShare | null;
  isAccepted: () => boolean;
  asked: () => Promise<void>;
  bridgeState: () => BridgeState;
}
export class ChatBridgeBackgroundSharing {
  private state = $state.raw<{
    isOn: boolean;
    isBusy: boolean;
    failure: BackgroundFailure | null;
  }>({ isOn: false, isBusy: false, failure: null });
  constructor(
    private readonly deps: ChatBridgeStoreDependencies,
    private readonly host: BackgroundHost,
  ) {}
  reset(): void {
    this.state = { isOn: false, isBusy: false, failure: null };
  }
  get background() {
    const { isSupported } = this.deps.background;
    return { isSupported, ...this.state };
  }

  /** Call straight from a click, because the browser may ask for permission. */
  async turnOnBackground(): Promise<void> {
    const { background } = this.deps;
    const share = this.host.share();
    if (!share || this.state.isBusy) return;
    if (!this.deps.isAllowed()) return;
    const isCurrent = () => this.host.share()?.key === share.key;
    this.state = { isOn: false, isBusy: true, failure: null };
    const failure = await background
      .turnOn(this.shareNow(share), this.deps.defaultVisibility(), isCurrent)
      .catch((): BackgroundFailure => "unavailable");
    if (!isCurrent()) return;
    this.state = { isOn: !failure, isBusy: false, failure };
    if (failure) return;
    // The vault can have changed while the browser asked for permission.
    this.refreshBackground();
  }

  private canRestoreBackground(share: SavedShare): boolean {
    return (
      this.deps.isAllowed() &&
      this.host.share()?.key === share.key &&
      !this.state.isBusy
    );
  }

  /** Shows a running share's real state, or turns it on after Allow. */
  async restoreBackground(share: SavedShare, isNew: boolean): Promise<void> {
    if (!this.deps.isAllowed()) return;
    const { background } = this.deps;
    // Undefined when it cannot be read, so who holds the slot is unknown.
    const saved = await background.load().catch(() => undefined);
    if (!this.canRestoreBackground(share)) return;
    if (saved?.key === share.key) {
      this.state = { isOn: true, isBusy: false, failure: null };
      this.refreshBackground();
      return this.refreshAddress();
    }
    // An older tab coming back may not take the slot from a newer share.
    if (!isNew && saved !== null) return;
    await this.restoreWantedBackground(share, isNew);
  }

  private async restoreWantedBackground(
    share: SavedShare,
    isNew: boolean,
  ): Promise<void> {
    const { background, deviceStorage } = this.deps;
    const wanted =
      isNew ||
      this.host.isAccepted() ||
      deviceStorage.getItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY);
    if (isNew) await this.host.asked();
    // Without a click the browser would refuse to ask, so do not try.
    if (wanted && background.isAllowed && this.canRestoreBackground(share))
      await this.turnOnBackground();
  }

  /** Without it the relay cannot wake this device, and nobody would notice. */
  async refreshAddress(): Promise<void> {
    const share = this.host.share();
    if (!share || !this.state.isOn || !this.deps.isAllowed()) return;
    // Offline, most likely. The next time the page wakes, it tries again.
    await this.deps.background.refreshAddress(share.key).catch(() => undefined);
  }

  /** The share, and whether it is paused right now. */
  private shareNow(
    share: SavedShare,
  ): SavedShare & { paused?: boolean; canWrite?: boolean } {
    return {
      ...share,
      ...(this.host.bridgeState().paused ? { paused: true } : {}),
      ...(typeof this.host.bridgeState().canWrite === "boolean"
        ? { canWrite: this.host.bridgeState().canWrite }
        : {}),
    };
  }

  /** The service worker reads this copy, so keep it as the page last was. */
  refreshBackground(): void {
    const share = this.host.share();
    if (!share || !this.state.isOn || !this.deps.isAllowed()) return;
    void this.deps.background
      .renew(this.shareNow(share), this.deps.defaultVisibility())
      .catch(() => undefined);
  }
}
