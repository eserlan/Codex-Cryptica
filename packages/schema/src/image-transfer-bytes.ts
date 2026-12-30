/** Shared bounded response reader; callers keep their own cancellation/error vocabulary. */
interface ReadOptions<E> {
  maxBytes: number;
  signal?: AbortSignal;
  onAbort: () => E;
  onReadError: (error: unknown) => E;
}

type ByteResult<E> =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; errorCode: "too_large"; message: string }
  | E;

const tooLarge = () => ({
  ok: false as const,
  errorCode: "too_large" as const,
  message: "Image exceeds the 10 MiB transfer limit.",
});

function concatenateChunks(
  chunks: Uint8Array[],
  totalBytes: number,
): Uint8Array {
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readStreamChunks<E>(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options: ReadOptions<E>,
): Promise<ByteResult<E>> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    if (options.signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      return options.onAbort();
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    totalBytes += value.byteLength;
    if (totalBytes > options.maxBytes) {
      await reader.cancel().catch(() => undefined);
      return tooLarge();
    }
    chunks.push(value);
  }
  return { ok: true, bytes: concatenateChunks(chunks, totalBytes) };
}

function declaredLengthExceedsLimit(
  response: Response,
  maxBytes: number,
): boolean {
  const declared = response.headers.get("Content-Length");
  if (declared === null || declared === "") return false;
  const length = Number(declared);
  return Number.isFinite(length) && length > maxBytes;
}

export async function readBoundedImageBytes<E>(
  response: Response,
  options: ReadOptions<E>,
): Promise<ByteResult<E>> {
  if (declaredLengthExceedsLimit(response, options.maxBytes)) {
    await response.body?.cancel?.().catch(() => undefined);
    return tooLarge();
  }
  if (!response.body) {
    if (options.signal?.aborted) return options.onAbort();
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > options.maxBytes
      ? tooLarge()
      : { ok: true, bytes };
  }
  const reader = response.body.getReader();
  try {
    return await readStreamChunks(reader, options);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    return options.onReadError(error);
  }
}
