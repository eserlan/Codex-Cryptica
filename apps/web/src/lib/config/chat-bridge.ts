import { IS_STAGING } from "./index";

const STAGING_RELAY_URL = "https://cc-mcp-staging.espen-erlandsen.workers.dev";
const PRODUCTION_RELAY_URL = "https://mcp.codexcryptica.com";

/**
 * The chat relay (`apps/workers/mcp-relay`) of this site. Each relay accepts
 * calls from its own site only. One build serves both sites.
 */
export const relayUrlFor = (isStaging: boolean): string =>
  isStaging ? STAGING_RELAY_URL : PRODUCTION_RELAY_URL;

export const CHAT_BRIDGE_RELAY_URL: string =
  import.meta.env?.VITE_CHAT_BRIDGE_URL ||
  relayUrlFor(IS_STAGING || Boolean(import.meta.env?.DEV));

/** Older connections were saved without a name, and are all from ChatGPT. */
export const chatClientName = (client?: string | null): string =>
  client || "ChatGPT";
/** The relay gives this name to a program on this computer. */
export const CLAUDE_CODE = "Claude Code";
/** The company that receives what the chat app reads. */
export const chatClientCompany = (client: string): string =>
  client === "Claude" || client === CLAUDE_CODE ? "Anthropic" : "OpenAI";

export const CHATGPT_PLUGINS_URL = "https://chatgpt.com/plugins";
/** OpenAI's own page on who can add a custom MCP server. */
export const CHATGPT_PLUGINS_HELP_URL =
  "https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt";

/**
 * Whether this site's relay accepts Claude. Keep it in step with `ALLOW_CLAUDE`
 * in `apps/workers/mcp-relay/wrangler.toml`: not in production yet (#6649).
 */
export const CLAUDE_CAN_CONNECT: boolean =
  IS_STAGING || Boolean(import.meta.env?.DEV);
export const CLAUDE_CONNECTORS_URL = "https://claude.ai/customize/connectors";
export const CLAUDE_CONNECTORS_HELP_URL =
  "https://claude.com/docs/connectors/custom/add-unlisted";

/** This tab's running share, so that a reload can pick it up again. */
export const CHAT_BRIDGE_SHARE_KEY = "codex-chat-bridge-share";
/** Held the trial password. Only removed now, as nothing asks for it. */
export const CHAT_BRIDGE_OLD_PASSWORD_KEY = "codex-chat-bridge-password";
/** On this device: the shares for which Allow covered everything. */
export const CHAT_BRIDGE_ACCEPTED_KEY = "codex-chat-bridge-accepted";
/** No longer set. Background answers once had a switch, and this kept it on. */
export const CHAT_BRIDGE_BACKGROUND_CHOICE_KEY = "codex-chat-bridge-background";
/** No longer set. The same, for images that the chat app sends. */
export const CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY =
  "codex-chat-bridge-direct-images";
/** No longer set. The same, for vault images that it sees. */
export const CHAT_BRIDGE_OUTBOUND_IMAGE_CHOICE_KEY =
  "codex-chat-bridge-outbound-images";
/** In the entry database, for the service worker, which cannot see a tab. */
export const CHAT_BRIDGE_BACKGROUND_KEY = "chat-bridge-background";
/** In the entry database, per-connection & per-vault grant registry. */
export const CHAT_BRIDGE_GRANTS_KEY = "chat-bridge-grants";
/** In the entry database, for the service worker, mirroring `codex_ai_disabled`. */
export const CHAT_BRIDGE_AI_DISABLED_KEY = "chat-bridge-ai-disabled";
/** In the entry database, per vault: changes that wait for the page. */
export const CHAT_BRIDGE_CHANGES_PREFIX = "chat-bridge-changes:";
/** In the entry database, per vault: bounded durable outcome receipts. */
export const CHAT_BRIDGE_RECEIPTS_PREFIX = "chat-bridge-receipts:";
/** Between tabs and the service worker. */
export const CHAT_BRIDGE_CHANNEL = "codex-chat-bridge";
/** Between tabs when the local per-vault grant registry changes. */
export const CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL =
  "codex-chat-bridge-grants-changed";
/** Sent on that channel once a client is connected in this tab. */
export const CHAT_BRIDGE_CONNECTED = "connected";
/** Sent on that channel once the service worker has stored a change. */
export const CHAT_BRIDGE_NEW_CHANGES = "new-changes";
