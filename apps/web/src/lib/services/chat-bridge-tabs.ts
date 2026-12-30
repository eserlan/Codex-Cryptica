import {
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_CONNECTED,
} from "#lib/config/chat-bridge.js";

const openChannel = () =>
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(CHAT_BRIDGE_CHANNEL);

interface Connected {
  type: typeof CHAT_BRIDGE_CONNECTED;
  /** The tab it comes from. A channel also reaches its own tab. */
  from: string;
  at: number;
}

const isNewer = (one: Connected, other: Connected) =>
  one.at === other.at ? one.from > other.from : one.at > other.at;

/** One per tab. */
export function createConnectionNews(
  tabId = String(Math.random()),
  now = Date.now,
) {
  // Two tabs can connect at the same moment. Both then agree on the newer one.
  let own: Connected | null = null;

  return {
    /**
     * Tells the other tabs that this one holds the connection now. The setup
     * can have begun in one of them, and another can hold an older connection.
     */
    announceConnected(open = openChannel): void {
      own = { type: CHAT_BRIDGE_CONNECTED, from: tabId, at: now() };
      const channel = open();
      channel?.postMessage(own);
      channel?.close();
    },

    /** Reports a connection in another tab that is newer than this tab's. */
    onConnectedElsewhere(listener: () => void, open = openChannel): () => void {
      const channel = open();
      if (!channel) return () => {};
      channel.onmessage = ({ data }: MessageEvent<Connected | undefined>) => {
        if (data?.type !== CHAT_BRIDGE_CONNECTED || data.from === tabId) return;
        if (!own || isNewer(data, own)) listener();
      };
      return () => channel.close();
    },
  };
}

export const { announceConnected, onConnectedElsewhere } =
  createConnectionNews();
