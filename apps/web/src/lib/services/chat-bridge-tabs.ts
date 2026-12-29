import {
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_CONNECTED,
} from "#lib/config/chat-bridge.js";

const openChannel = () =>
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(CHAT_BRIDGE_CHANNEL);

/** Tells the tab where the setup began. The sign-in opens a tab of its own. */
export function announceConnected(open = openChannel): void {
  const channel = open();
  channel?.postMessage(CHAT_BRIDGE_CONNECTED);
  channel?.close();
}

export function onConnectedElsewhere(
  listener: () => void,
  open = openChannel,
): () => void {
  const channel = open();
  if (!channel) return () => {};
  channel.onmessage = ({ data }) => {
    if (data === CHAT_BRIDGE_CONNECTED) listener();
  };
  return () => channel.close();
}
