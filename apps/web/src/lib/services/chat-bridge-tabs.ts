import {
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_CONNECTED,
} from "#lib/config/chat-bridge.js";

const openChannel = () =>
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(CHAT_BRIDGE_CHANNEL);

// A channel also reaches the other channels of its own tab.
const THIS_TAB = String(Math.random());

/**
 * Tells the other tabs that this one holds the connection now. The setup can
 * have begun in one of them, and another can hold an older connection.
 */
export function announceConnected(open = openChannel, from = THIS_TAB): void {
  const channel = open();
  channel?.postMessage({ type: CHAT_BRIDGE_CONNECTED, from });
  channel?.close();
}

export function onConnectedElsewhere(
  listener: () => void,
  open = openChannel,
): () => void {
  const channel = open();
  if (!channel) return () => {};
  channel.onmessage = ({ data }) => {
    if (data?.type === CHAT_BRIDGE_CONNECTED && data.from !== THIS_TAB)
      listener();
  };
  return () => channel.close();
}
