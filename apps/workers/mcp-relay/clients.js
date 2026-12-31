const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

/**
 * Claude Code listens on this computer, on a free port that changes each time.
 * Only the port may vary. Any program here could listen, so this name says
 * where a sign-in ends, and proves nothing.
 */
const CLAUDE_CODE_CALLBACK_RE =
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?\/callback$/;
const CLAUDE_CODE = { name: "Claude Code", isLocal: true };

const CHATGPT_CALLBACK_RE =
  /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/;

/** The one for servers added by hand, and the one of our listing (#6647). */
const chatgptCallbacks = (env) =>
  [env.CALLBACK, env.LISTING_CALLBACK].filter(Boolean);

export const hasValidCallback = (env) =>
  Boolean(env.CALLBACK) &&
  chatgptCallbacks(env).every((callback) => CHATGPT_CALLBACK_RE.test(callback));

/**
 * The chat apps on the web that may connect. Each has exact callbacks, never a
 * pattern, so a sign-in can only end at that app. That is what makes the name
 * true: a client chooses the name it registers with by itself.
 */
const clients = (env) => [
  ...chatgptCallbacks(env).map((callback) => ({
    name: "ChatGPT",
    origin: "https://chatgpt.com",
    callback,
  })),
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

const isClaudeCode = (env, callback) =>
  env.ALLOW_CLAUDE === "true" &&
  typeof callback === "string" &&
  CLAUDE_CODE_CALLBACK_RE.test(callback);

/** The chat app that this callback belongs to, or null. */
export const clientFor = (env, callback) =>
  clients(env).find((client) => client.callback === callback) ??
  (isClaudeCode(env, callback) ? CLAUDE_CODE : null);

export const isClientOrigin = (env, origin) =>
  clients(env).some((client) => client.origin === origin);
