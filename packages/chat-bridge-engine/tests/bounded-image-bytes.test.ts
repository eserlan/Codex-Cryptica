import { describe, expect, it } from "bun:test";
import { readBoundedImageBytes } from "schema";
import { fetchRelayTransferBytes } from "../src/image-transfer-relay-bytes";

const options = {
  maxBytes: 3,
  onAbort: () => ({ ok: false as const, errorCode: "cancelled" }),
  onReadError: () => ({ ok: false as const, errorCode: "read_failed" }),
};

describe("bounded image response reading", () => {
  it("joins nonempty chunks at the exact byte limit and tolerates invalid declared lengths", async () => {
    for (const length of ["", "garbage", "Infinity", "3"]) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array());
          controller.enqueue(new Uint8Array([1]));
          controller.enqueue(new Uint8Array([2, 3]));
          controller.close();
        },
      });
      expect(
        await readBoundedImageBytes(
          new Response(body, { headers: { "Content-Length": length } }),
          options,
        ),
      ).toEqual({ ok: true, bytes: new Uint8Array([1, 2, 3]) });
    }
  });

  it("cancels oversized streams from headers or actual streamed bytes", async () => {
    for (const declared of ["4", "2"]) {
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(4));
        },
        cancel() {
          cancelled = true;
        },
      });
      expect(
        await readBoundedImageBytes(
          new Response(body, { headers: { "Content-Length": declared } }),
          options,
        ),
      ).toMatchObject({ ok: false, errorCode: "too_large" });
      expect(cancelled).toBe(true);
    }
  });

  it("preserves caller cancellation and read-failure mapping", async () => {
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await readBoundedImageBytes(new Response(new Uint8Array([1])), {
        ...options,
        signal: aborted.signal,
      }),
    ).toMatchObject({ errorCode: "cancelled" });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("read failed"));
      },
    });
    expect(
      await readBoundedImageBytes(new Response(body), options),
    ).toMatchObject({ errorCode: "read_failed" });
  });

  it("caps bodyless arrayBuffer fallbacks and checks abort before reading", async () => {
    const response = (size: number) =>
      ({
        headers: new Headers(),
        body: null,
        arrayBuffer: async () => new ArrayBuffer(size),
      }) as Response;
    expect(await readBoundedImageBytes(response(3), options)).toEqual({
      ok: true,
      bytes: new Uint8Array(3),
    });
    expect(await readBoundedImageBytes(response(4), options)).toMatchObject({
      errorCode: "too_large",
    });
    expect(
      await readBoundedImageBytes(response(3), {
        ...options,
        signal: AbortSignal.abort(),
      }),
    ).toMatchObject({ errorCode: "cancelled" });
  });
});

describe("relay byte download", () => {
  const request = {
    relayUrl: "https://relay.example/",
    transferId: "tr_a",
    sessionKey: "session",
    relayTransferToken: "token",
  };
  it("uses private no-cache GET credentials and the shared bounded reader", async () => {
    const result = await fetchRelayTransferBytes({
      ...request,
      fetch: async (url, init) => {
        expect(url).toBe("https://relay.example/transfer/tr_a");
        expect(init).toMatchObject({
          method: "GET",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          headers: {
            "X-Browser-Secret": "session",
            "X-Relay-Transfer-Token": "token",
          },
        });
        return new Response(new Uint8Array([1, 2]));
      },
    });
    expect(result).toEqual({ ok: true, bytes: new Uint8Array([1, 2]) });
  });

  it("maps fetch and HTTP failures, and never fetches after cancellation", async () => {
    for (const fetch of [
      async () => {
        throw new Error("network");
      },
      async () => new Response(null, { status: 404 }),
    ]) {
      expect(await fetchRelayTransferBytes({ ...request, fetch })).toEqual({
        ok: false,
        errorCode: "unavailable",
        message: "Could not download the staged image from the relay.",
      });
    }
    expect(
      await fetchRelayTransferBytes({
        ...request,
        signal: AbortSignal.abort(),
        fetch: async () => {
          throw new Error("must not fetch");
        },
      }),
    ).toEqual({
      ok: false,
      errorCode: "unavailable",
      message: "Direct image download was cancelled or timed out.",
    });
  });
});
