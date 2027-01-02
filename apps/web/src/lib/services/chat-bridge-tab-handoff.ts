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

export type TabHolderProbeResult = "held" | "free" | "unknown";

/**
 * Probes open tabs via `BroadcastChannel`. Resolves `"held"` immediately if an
 * active, unpaused, connected tab (or a legacy `"me"` tab) answers, `"free"`
 * once `replyMs` elapses without an active holder, or `"unknown"` when
 * `BroadcastChannel` is unavailable or probing throws (so callers fail closed
 * and avoid interrupting an unseen healthy tab).
 */
export async function probeTabShareHolder(
  openChannel: () => TabHandoffChannel | null,
  replyMs = 400,
): Promise<TabHolderProbeResult> {
  let channel: TabHandoffChannel | null = null;
  try {
    channel = openChannel();
  } catch {
    return "unknown";
  }
  if (!channel) return "unknown";

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<TabHolderProbeResult>((resolve) => {
      let settled = false;
      const finish = (status: TabHolderProbeResult) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve(status);
      };
      timer = setTimeout(() => finish("free"), replyMs);
      channel!.onmessage = (event: { data: unknown }) => {
        if (isActiveHolderReply(event?.data)) finish("held");
      };
      // Keep the `"who"` string query so pre-handoff tabs still reply `"me"`.
      try {
        channel!.postMessage("who");
      } catch {
        finish("unknown");
      }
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

/**
 * Returns `true` when another tab actively holds the share OR ownership cannot
 * be determined (`"unknown"`), blocking automatic takeover unless `"free"`.
 */
export async function isShareHeldElsewhere(
  openChannel: () => TabHandoffChannel | null,
  replyMs = 400,
): Promise<boolean> {
  return (await probeTabShareHolder(openChannel, replyMs)) !== "free";
}
