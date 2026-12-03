import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

/**
 * A player in a live P2P session. `guestUsername` identifies the session and
 * survives transport disconnects, unlike the connection status.
 */
export function isLiveSessionGuest(): boolean {
  return sessionModeStore.isGuestMode && !!sessionModeStore.guestUsername;
}
