export interface TabHolderState {
  /** True when the tab currently has the paired vault open and unpaused. */
  activeOnVault: boolean;
  /** True when the tab has paused the share on another vault. */
  paused: boolean;
  /** True when the tab has an active relay connection (`paired` or `waiting-for-client`). */
  connected: boolean;
}

export interface TabHolderReply extends TabHolderState {
  type: "holder";
}

export type TabHandoffChannel = Pick<
  BroadcastChannel,
  "postMessage" | "onmessage" | "close"
>;

/**
 * Accepts both the legacy string `"who"` query (needed for staggered deploys
 * with older tabs) and structured `{ type: "who" }`.
 */
export function isTabHolderQuery(data: unknown): boolean {
  if (data === "who") return true;
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "who"
  );
}

/**
 * Returns `true` only when another tab is actively holding the share on the
 * paired vault (`"me"` for legacy tabs, or a structured `holder` reply that is
 * `activeOnVault`, not `paused`, and `connected`).
 */
export function isActiveHolderReply(data: unknown): boolean {
  if (data === "me") return true;
  if (typeof data !== "object" || data === null) return false;
  const reply = data as Partial<TabHolderReply>;
  if (reply.type !== "holder") return false;
  return (
    reply.activeOnVault === true &&
    reply.paused !== true &&
    reply.connected === true
  );
}

/**
 * Sanitizes holder state down to non-secret boolean metadata so vault IDs,
 * vault names, share keys, and tokens are never broadcast across tabs.
 */
export function toTabHolderReply(state: TabHolderState): TabHolderReply {
  return {
    type: "holder",
    activeOnVault: Boolean(state.activeOnVault),
    paused: Boolean(state.paused),
    connected: Boolean(state.connected),
  };
}

/**
 * Responds to `"who"` handoff probes with structured non-secret holder state.
 */
export function holdTabShare(
  openChannel: () => TabHandoffChannel | null,
  getState: () => TabHolderState,
): () => void {
  let channel: TabHandoffChannel | null = null;
  try {
    channel = openChannel();
  } catch {
    return () => {};
  }
  if (!channel) return () => {};
  channel.onmessage = (event: { data: unknown }) => {
    if (!isTabHolderQuery(event?.data)) return;
    channel.postMessage(toTabHolderReply(getState()));
  };
  return () => {
    try {
      channel.close();
    } catch {
      // Ignore already-closed channel.
    }
  };
}

/**
 * Probes open tabs via `BroadcastChannel`. Resolves `true` immediately if an
 * active, unpaused, connected tab (or a legacy `"me"` tab) answers; yielding
 * paused/disconnected replies do not stop waiting for another active tab until
 * `replyMs` elapses.
 */
export async function isShareHeldElsewhere(
  openChannel: () => TabHandoffChannel | null,
  replyMs = 400,
): Promise<boolean> {
  let channel: TabHandoffChannel | null = null;
  try {
    channel = openChannel();
  } catch {
    return false;
  }
  if (!channel) return false;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (held: boolean) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve(held);
      };
      timer = setTimeout(() => finish(false), replyMs);
      channel!.onmessage = (event: { data: unknown }) => {
        if (isActiveHolderReply(event?.data)) finish(true);
      };
      // Keep the `"who"` string query so pre-handoff tabs still reply `"me"`.
      channel!.postMessage("who");
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    try {
      channel.close();
    } catch {
      // Ignore already-closed channel.
    }
  }
}
