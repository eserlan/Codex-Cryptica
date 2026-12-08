export class PayloadTooLargeError extends Error {}

async function readBytesWithLimit(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declaredLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new PayloadTooLargeError(
      `Payload exceeded size limit (${maxBytes} bytes)`,
    );
  }
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError(
        `Payload exceeded size limit (${maxBytes} bytes)`,
      );
    }
    chunks.push(value);
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readTextWithLimit(
  request: Request,
  maxBytes: number,
): Promise<string> {
  const body = await readBytesWithLimit(request, maxBytes);
  if (!body) {
    throw new PayloadTooLargeError(
      `Payload exceeded size limit (${maxBytes} bytes)`,
    );
  }
  return new TextDecoder().decode(body);
}
