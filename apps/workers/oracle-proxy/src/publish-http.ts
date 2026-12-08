export interface PublishEnv {
  BUCKET?: any; // R2Bucket
  ALLOWED_ORIGINS?: string;
  ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS?: string;
  TURNSTILE_SECRET_KEY?: string;
}

/** Extract a token from the authorization header. */
export function getWriteToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (!auth) return null;
  if (auth.startsWith("Bearer ")) return auth.substring(7).trim();
  return auth.trim();
}

/** Publish route origin validation is performed by the outer router. */
export function getCorsHeaders(
  requestHeaders: Headers,
  _env: PublishEnv,
): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": requestHeaders.get("Origin") || "",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Requested-With, X-Turnstile-Token, X-Filename",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  };
}

export function jsonResponse(
  value: unknown,
  cors: Record<string, string>,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { ...cors, "Content-Type": "application/json", ...headers },
  });
}

export function publishError(
  message: string,
  cors: Record<string, string>,
  status: number,
): Response {
  return jsonResponse({ error: { message } }, cors, status);
}

export function getBucketError(
  env: PublishEnv,
  cors: Record<string, string>,
): Response | null {
  return env.BUCKET
    ? null
    : new Response("Internal Server Error", { status: 500, headers: cors });
}
