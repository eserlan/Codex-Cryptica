import { type BridgeEndDetail, type BridgeEndReason } from "chat-bridge-engine";

/** What to tell the user when a connection with this chat app has ended. */
export const endMessage = (
  reason: BridgeEndReason,
  client: string,
  detail?: BridgeEndDetail,
): string => {
  if (reason === "opened-elsewhere" && detail === "newer_client_active") {
    return "Another tab with a newer version of Codex Cryptica took over the {client} connection. Reload this tab to update it; you do not need to connect again.".replaceAll(
      "{client}",
      client,
    );
  }
  return END_MESSAGES[reason].replaceAll("{client}", client);
};

const END_MESSAGES: Record<BridgeEndReason, string> = {
  disconnected: "{client} is disconnected.",
  "vault-changed": "{client} was disconnected because you changed vault.",
  "vault-deleted": "{client} was disconnected because its vault was deleted.",
  expired: "{client} was disconnected because the connection was not used.",
  "connection-lost":
    "The {client} connection has ended. Connect again from {client}.",
  "opened-elsewhere": "Another tab took over the {client} connection.",
  "ended-elsewhere":
    "{client} was disconnected from another tab or a notification.",
  refused:
    "The relay could not confirm that this is a real browser. Try again, or reload the page first.",
  unverified:
    "The check that you are not a robot could not run. An ad or script blocker may stop it. Allow challenges.cloudflare.com, then try again.",
  full: "No more new connections can be made today. Try again tomorrow.",
  closed: "New connections are turned off for now. Try again later.",
  "rate-limited": "Too many attempts. Wait a minute, then try again.",
  unreachable: "The relay could not be reached. Check your connection.",
};
