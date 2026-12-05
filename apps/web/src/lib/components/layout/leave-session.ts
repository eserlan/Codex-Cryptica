import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { basePath } from "#lib/utils/base-path.js";

export interface LeaveSessionDeps {
  confirm: () => Promise<boolean>;
  /** Returns a way to put focus back where it is now. */
  rememberFocus: () => () => void;
  leave: () => Promise<void>;
  reload: () => void;
  warn: (message: string, error: unknown) => void;
}

/**
 * The one way out of a live session (#5461). It ends with a full page load, so
 * nothing the host shared stays in the vault, search or map stores, and the
 * player's own vault loads as usual.
 */
export function createLeaveSession(deps: LeaveSessionDeps) {
  let pending = false;
  return async () => {
    if (pending) return;
    pending = true;
    // Taken first: the dialog makes the page behind it inert, which drops
    // focus before the dialog can see where it was.
    const restoreFocus = deps.rememberFocus();
    if (!(await deps.confirm())) {
      restoreFocus();
      pending = false;
      return;
    }
    try {
      await deps.leave();
    } catch (error) {
      // The connection is closed either way; the page load drops the rest.
      deps.warn("[Guest Mode] Could not tell the host you left:", error);
    }
    deps.reload();
  };
}

export const leaveLiveSession = createLeaveSession({
  confirm: () =>
    notificationStore.confirm({
      title: "Leave session?",
      message: "To come back you need the host's link and a player name.",
      confirmLabel: "Leave session",
      cancelLabel: "Stay",
    }),
  rememberFocus: () => {
    const element = document.activeElement as HTMLElement | null;
    // A frame later, once the page is no longer inert.
    return () => requestAnimationFrame(() => element?.focus());
  },
  leave: async () =>
    (
      await import("#lib/cloud-bridge/p2p/guest-service.js")
    ).p2pGuestService.leaveSession(),
  reload: () => window.location.assign(`${basePath()}/`),
  warn: (message, error) => console.warn(message, error),
});
