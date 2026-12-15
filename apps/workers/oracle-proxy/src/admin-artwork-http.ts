import type { D1DatabaseLike } from "./answer-aggregates";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";
import type { KVNamespaceLike } from "./feature-flags";
import type { RateLimiterBinding } from "./rate-limiting";

export interface AdminArtworkEnv extends CloudBackupEnv {
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  FEATURE_FLAGS?: KVNamespaceLike;
  ANSWER_AGGREGATES?: D1DatabaseLike;
  ADMIN_ARTWORK_GENERATE_RATE_LIMITER?: RateLimiterBinding;
}

export function fail(
  request: Request,
  message: string,
  status: number,
  env: AdminArtworkEnv = {},
  code?: string,
) {
  return json(
    request,
    { error: { message, ...(code ? { code } : {}) } },
    status,
    {},
    env,
  );
}

export function withAudit(
  request: Request,
  body: object,
  audited: boolean,
  env: AdminArtworkEnv = {},
) {
  return json(
    request,
    audited ? body : { ...body, auditFailed: true },
    200,
    {},
    env,
  );
}

function contentLengthError(
  request: Request,
  maximum: number,
): "too-large" | "invalid" | null {
  const rawLength = request.headers.get("Content-Length");
  if (rawLength === null) return null;
  const declared = Number(rawLength);
  if (!Number.isSafeInteger(declared) || declared < 0) return "invalid";
  return declared > maximum ? "too-large" : null;
}

async function readBodyChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maximum: number,
): Promise<
  { chunks: Uint8Array[]; length: number } | { error: "too-large" | "invalid" }
> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximum) {
        await reader.cancel();
        return { error: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "invalid" };
  }
  return { chunks, length };
}

function joinBodyChunks(chunks: Uint8Array[], length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedBody(
  request: Request,
  maximum: number,
): Promise<{ bytes: Uint8Array } | { error: "too-large" | "invalid" }> {
  const declaredError = contentLengthError(request, maximum);
  if (declaredError) return { error: declaredError };
  if (!request.body) return { bytes: new Uint8Array() };
  const read = await readBodyChunks(request.body.getReader(), maximum);
  if ("error" in read) return read;
  return { bytes: joinBodyChunks(read.chunks, read.length) };
}

export async function readJson(
  request: Request,
  maximum: number,
): Promise<{ value: unknown } | { error: "too-large" | "invalid" }> {
  const body = await readBoundedBody(request, maximum);
  if ("error" in body) return body;
  try {
    return { value: JSON.parse(new TextDecoder().decode(body.bytes)) };
  } catch {
    return { error: "invalid" };
  }
}
