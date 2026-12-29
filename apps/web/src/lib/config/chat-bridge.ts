/**
 * Where the ChatGPT relay lives (`apps/workers/mcp-relay`). It is a staging
 * trial (#6472): the relay accepts calls from the staging site only, and the
 * panel that uses it is behind the `chatBridge` flag.
 */
const STAGING_RELAY_URL = "https://cc-mcp-staging.espen-erlandsen.workers.dev";

export const CHAT_BRIDGE_RELAY_URL: string =
  import.meta.env?.VITE_CHAT_BRIDGE_URL || STAGING_RELAY_URL;

export const CHATGPT_PLUGINS_URL = "https://chatgpt.com/plugins";
/** OpenAI's own page on who can add a custom MCP server. */
export const CHATGPT_PLUGINS_HELP_URL =
  "https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt";

/** This tab's running share, so that a reload can pick it up again. */
export const CHAT_BRIDGE_SHARE_KEY = "codex-chat-bridge-share";
/** The trial password, kept on this device once the relay accepted it. */
export const CHAT_BRIDGE_PASSWORD_KEY = "codex-chat-bridge-password";
/** Set on this device once the user turned background answers on. */
export const CHAT_BRIDGE_BACKGROUND_CHOICE_KEY = "codex-chat-bridge-background";
/** Set on this device once the user explicitly opted into Cloudflare relay image fetches. */
export const CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY =
  "codex-chat-bridge-direct-images";
/** Set on this device once the user explicitly opted into outbound vault image previews and exports. */
export const CHAT_BRIDGE_OUTBOUND_IMAGE_CHOICE_KEY =
  "codex-chat-bridge-outbound-images";
/** In the entry database, for the service worker, which cannot see a tab. */
export const CHAT_BRIDGE_BACKGROUND_KEY = "chat-bridge-background";
/** In the entry database, for the service worker, mirroring `codex_ai_disabled`. */
export const CHAT_BRIDGE_AI_DISABLED_KEY = "chat-bridge-ai-disabled";
/** In the entry database, per vault: changes that wait for the page. */
export const CHAT_BRIDGE_CHANGES_PREFIX = "chat-bridge-changes:";
/** Between tabs and the service worker. */
export const CHAT_BRIDGE_CHANNEL = "codex-chat-bridge";
/** Sent on that channel once a client is connected in this tab. */
export const CHAT_BRIDGE_CONNECTED = "connected";
/** Sent on that channel once the service worker has stored a change. */
export const CHAT_BRIDGE_NEW_CHANGES = "new-changes";
