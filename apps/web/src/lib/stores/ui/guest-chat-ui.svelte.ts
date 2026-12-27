/**
 * Lightweight reactive UI state for the Guest Character Chat modal so navigation
 * and modal hosts do not statically pull `guest-chat.svelte.ts` or
 * `@codex/oracle-engine` into the `/(app)` entry graph.
 */
class GuestChatUIState {
  showChatModal = $state(false);
}

const GUEST_CHAT_UI_KEY = "__codex_guest_chat_ui__";
export const guestChatUI: GuestChatUIState =
  (globalThis as any)[GUEST_CHAT_UI_KEY] ??
  ((globalThis as any)[GUEST_CHAT_UI_KEY] = new GuestChatUIState());
