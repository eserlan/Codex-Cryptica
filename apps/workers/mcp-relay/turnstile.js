const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Must match the action that the app asks for. */
export const TURNSTILE_ACTION = "connect_client";
const TIMEOUT_MS = 8000;

/** Tests use a stand-in, which only a Worker on this machine may have. */
const verifyUrl = (env) =>
  env.ORIGIN.startsWith("http://127.0.0.1:") && env.TURNSTILE_VERIFY_URL
    ? env.TURNSTILE_VERIFY_URL
    : VERIFY_URL;

/**
 * Whether Cloudflare vouches for this token, made in our app for this purpose.
 * Anything unexpected counts as a no.
 */
export async function passesTurnstile(env, token, address) {
  if (!env.TURNSTILE_SECRET_KEY || !token || token.length > 2048) return false;
  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });
  if (address) body.set("remoteip", address);
  try {
    const response = await fetch(verifyUrl(env), {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = response.ok ? await response.json() : null;
    return (
      result?.success === true &&
      result.action === TURNSTILE_ACTION &&
      result.hostname === new URL(env.APP_ORIGIN).hostname
    );
  } catch {
    return false;
  }
}
