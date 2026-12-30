const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const CHATGPT_CALLBACK_RE =
  /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/;

export const hasValidCallback = (env) =>
  Boolean(env.CALLBACK) && CHATGPT_CALLBACK_RE.test(env.CALLBACK);

/**
 * The chat apps that may connect. Each has one exact callback, never a pattern,
 * so a sign-in can only end at that app. That is what makes the name true: a
 * client chooses the name it registers with by itself.
 */
const clients = (env) => [
  { name: "ChatGPT", origin: "https://chatgpt.com", callback: env.CALLBACK },
  ...(env.ALLOW_CLAUDE === "true"
    ? [
        {
          name: "Claude",
          origin: "https://claude.ai",
          callback: CLAUDE_CALLBACK,
        },
      ]
    : []),
];

/** The chat app that this callback belongs to, or null. */
export const clientFor = (env, callback) =>
  clients(env).find((client) => client.callback === callback) ?? null;

export const isClientOrigin = (env, origin) =>
  clients(env).some((client) => client.origin === origin);
