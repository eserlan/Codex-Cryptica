import {
  CopyrightReportSchema,
  CopyrightReport,
} from "../../../../packages/schema/src/publishing";
import {
  type Clock,
  type IdGenerator,
  systemClock,
  systemIdGenerator,
} from "./runtime";
import { verifyTurnstile } from "./turnstile";
import { removeReportIndex, writeReportIndex } from "./report-index";

interface ReportsEnv {
  BUCKET?: any; // R2Bucket
  TURNSTILE_SECRET_KEY?: string;
  PUBLISH_CREATE_RATE_LIMITER?: any;
  PUBLISH_WRITE_RATE_LIMITER?: any;
}

function getHeaders(
  requestHeaders: Headers,
  _env: ReportsEnv,
): Record<string, string> {
  const origin = requestHeaders.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Turnstile-Token",
    "Content-Type": "application/json",
  };
}

export async function handleCopyrightReport(
  request: Request,
  env: ReportsEnv,
  deps: { clock?: Clock; idGenerator?: IdGenerator } = {},
): Promise<Response> {
  const { clock = systemClock, idGenerator = systemIdGenerator } = deps;
  const headers = getHeaders(request.headers, env);

  if (!env.BUCKET) {
    return new Response(
      JSON.stringify({ error: { message: "Storage is not configured" } }),
      { status: 500, headers },
    );
  }

  // Check rate limit if limiter exists in env
  const limiter =
    env.PUBLISH_CREATE_RATE_LIMITER || env.PUBLISH_WRITE_RATE_LIMITER;
  if (limiter) {
    const ip = request.headers.get("CF-Connecting-IP") || "anonymous";
    const { success } = await limiter.limit({ key: `report:${ip}` });
    if (!success) {
      return new Response(
        JSON.stringify({
          error: {
            message: "Too many report submissions. Please try again later.",
          },
        }),
        { status: 429, headers },
      );
    }
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ error: { message: "Invalid JSON payload" } }),
      { status: 400, headers },
    );
  }

  if (!body || typeof body !== "object") {
    return new Response(
      JSON.stringify({
        error: { message: "Request body must be a JSON object" },
      }),
      { status: 400, headers },
    );
  }

  // Check required fields
  const missing: string[] = [];
  if (
    !body.vaultUrl ||
    typeof body.vaultUrl !== "string" ||
    !body.vaultUrl.trim()
  ) {
    missing.push("vaultUrl");
  }
  if (
    !body.reporterContact ||
    typeof body.reporterContact !== "string" ||
    !body.reporterContact.trim()
  ) {
    missing.push("reporterContact");
  }
  if (missing.length > 0) {
    return new Response(
      JSON.stringify({
        error: {
          message: `Required fields missing: ${missing.join(", ")}`,
        },
      }),
      { status: 400, headers },
    );
  }

  // Verify Turnstile
  const turnstileToken =
    body.turnstileToken || request.headers.get("X-Turnstile-Token");
  const isVerified = await verifyTurnstile(
    request,
    env.TURNSTILE_SECRET_KEY,
    "copyright_report",
    turnstileToken,
  );
  if (!isVerified) {
    return new Response(
      JSON.stringify({ error: { message: "Turnstile verification failed" } }),
      { status: 403, headers },
    );
  }

  const reportId = idGenerator.uuid();
  const receivedAt = new Date(clock.now()).toISOString();
  const vaultUrl: string = body.vaultUrl.trim();

  // Extract publishId from vaultUrl
  let publishId: string | undefined;
  const match = vaultUrl.match(/\/guest\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    publishId = match[1];
  }

  // Determine vaultState
  let vaultState: "listed" | "published-unlisted" | "not-found" = "not-found";
  if (publishId) {
    const listing = await env.BUCKET.head(
      `directory/listings/${publishId}.json`,
    ).catch(() => null);
    if (listing) {
      vaultState = "listed";
    } else {
      const bundle = await env.BUCKET.head(
        `published/${publishId}/bundle.json`,
      ).catch(() => null);
      if (bundle) {
        vaultState = "published-unlisted";
      }
    }
  }

  const reportPayload: CopyrightReport = {
    schemaVersion: 1,
    reportId,
    vaultUrl,
    publishId,
    rightsHolder:
      typeof body.rightsHolder === "string" && body.rightsHolder.trim()
        ? body.rightsHolder.trim()
        : undefined,
    material:
      typeof body.material === "string" && body.material.trim()
        ? body.material.trim()
        : undefined,
    reporterContact: body.reporterContact.trim(),
    details:
      typeof body.details === "string" && body.details.trim()
        ? body.details.trim()
        : undefined,
    receivedAt,
    vaultState,
  };

  // Validate strict schema
  const parsed = CopyrightReportSchema.safeParse(reportPayload);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: {
          message: `Validation error: ${parsed.error.message}`,
        },
      }),
      { status: 400, headers },
    );
  }

  // Index first: an entry whose report never landed is skipped when listed,
  // but a stored report missing from the index would never reach the inbox.
  await writeReportIndex(env, {
    reportId,
    publishId,
    receivedAt,
    status: "open",
  });
  await storeReport(env, reportId, publishId, receivedAt, parsed.data);

  return new Response(
    JSON.stringify({
      reportId,
      receivedAt,
    }),
    { status: 200, headers },
  );
}

async function storeReport(
  env: ReportsEnv,
  reportId: string,
  publishId: string | undefined,
  receivedAt: string,
  report: CopyrightReport,
): Promise<void> {
  try {
    await env.BUCKET.put(
      `moderation/reports/${reportId}.json`,
      JSON.stringify(report),
      {
        customMetadata: {
          reportId,
          publishId: publishId || "unknown",
          receivedAt,
        },
      },
    );
  } catch (cause) {
    // No report, no index entry: a world's report count stays truthful.
    await removeReportIndex(env, { reportId, publishId, receivedAt }).catch(
      () => undefined,
    );
    throw cause;
  }
}
