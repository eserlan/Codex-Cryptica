import { describe, expect, it } from "bun:test";
import { ConnectRequests } from "../src/index";

const relayUrl = "https://relay.example.org";
const address = "https://chatgpt.com/callback?code=c";

function setup(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const requests = new ConnectRequests({
    relayUrl,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return answer();
    },
  });
  return { requests, calls };
}

describe("ConnectRequests", () => {
  it("asks who is waiting without using cookies", async () => {
    const waiting = { client: "ChatGPT", expiresAt: 5 };
    const { requests, calls } = setup(() => Response.json(waiting));

    expect(await requests.show("t")).toEqual({ ok: true, value: waiting });
    expect(calls[0].url).toBe(relayUrl + "/request");
    expect(calls[0].init.credentials).toBe("omit");
    expect(String(calls[0].init.body)).toBe("request=t");
  });

  it("sends the ticket with the pairing code, once", async () => {
    const { requests, calls } = setup(() =>
      Response.json({ redirectTo: address }),
    );

    expect(await requests.approve("t", "c")).toEqual({
      ok: true,
      value: address,
    });
    expect(calls.map(({ url }) => url)).toEqual([relayUrl + "/approve"]);
    expect(String(calls[0].init.body)).toBe("request=t&code=c");
  });

  it("returns the client's address after a refusal by the user", async () => {
    const { requests, calls } = setup(() =>
      Response.json({ redirectTo: address }),
    );
    expect(await requests.decline("t")).toEqual({ ok: true, value: address });
    expect(calls[0].url).toBe(relayUrl + "/decline");
  });

  it.each([
    [410, "expired"],
    [403, "refused"],
    [429, "refused"],
  ] as const)("reports a %i as %s", async (status, reason) => {
    const { requests } = setup(() => new Response(null, { status }));
    expect(await requests.approve("t", "c")).toEqual({ ok: false, reason });
  });

  it.each([
    "http://localhost:3118/callback?code=c",
    "http://127.0.0.1:3118/callback?code=c",
  ])("passes on %s, which stays on this computer", async (redirectTo) => {
    const { requests } = setup(() => Response.json({ redirectTo }));
    const passedOn = { ok: true, value: redirectTo };
    expect(await requests.approve("t", "c")).toEqual(passedOn);
  });

  it.each([
    "javascript:alert(1)",
    "http://chatgpt.com/",
    "http://localhost.evil.example/callback",
    "http://localhost@evil.example/callback",
    "ftp://localhost/callback",
    "nonsense",
    7,
    null,
  ])("does not pass on the address %p", async (redirectTo) => {
    const { requests } = setup(() => Response.json({ redirectTo }));
    expect(await requests.approve("t", "c")).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("does not retry an approval whose answer was lost", async () => {
    const { requests, calls } = setup(() => {
      throw new TypeError("offline");
    });
    expect(await requests.approve("t", "c")).toEqual({
      ok: false,
      reason: "unreachable",
    });
    expect(calls).toHaveLength(1);
  });
});
