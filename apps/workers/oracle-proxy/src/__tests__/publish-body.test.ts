import { describe, expect, it, vi } from "vitest";
import { PayloadTooLargeError, readTextWithLimit } from "../publish-body";

function streamedRequest(chunks: Uint8Array[], cancel = vi.fn()) {
  let index = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
    cancel,
  });
  return new Request("https://proxy.local", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
}

describe("bounded publish body reading", () => {
  it("decodes multiple UTF-8 chunks at the exact byte limit", async () => {
    const bytes = new TextEncoder().encode("café");
    const request = streamedRequest([bytes.slice(0, 4), bytes.slice(4)]);
    expect(await readTextWithLimit(request, bytes.length)).toBe("café");
  });

  it("returns empty text for an absent body", async () => {
    expect(await readTextWithLimit(new Request("https://proxy.local"), 5)).toBe(
      "",
    );
  });

  it("rejects an oversized declared length before consuming the body", async () => {
    const request = new Request("https://proxy.local", {
      method: "POST",
      headers: { "Content-Length": "6" },
      body: "small",
    });
    await expect(readTextWithLimit(request, 5)).rejects.toThrow(
      PayloadTooLargeError,
    );
    expect(request.bodyUsed).toBe(false);
  });

  it("cancels a stream exceeding the limit despite a small declared length", async () => {
    const cancel = vi.fn();
    const request = streamedRequest(
      [new Uint8Array(3), new Uint8Array(3), new Uint8Array(1)],
      cancel,
    );
    request.headers.set("Content-Length", "1");
    await expect(readTextWithLimit(request, 5)).rejects.toThrow(
      "Payload exceeded size limit (5 bytes)",
    );
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("propagates stream failures", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new Error("reader failed"));
      },
    });
    const request = new Request("https://proxy.local", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);
    await expect(readTextWithLimit(request, 5)).rejects.toThrow(
      "reader failed",
    );
  });
});
