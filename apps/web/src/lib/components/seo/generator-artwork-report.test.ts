import { afterEach, expect, it, vi } from "vitest";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "./generator-artwork-report";
import { captureGenerator } from "./generator-artwork-subjects";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
  resetActiveArtworkVocabulary,
  setActiveArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
const fake = {
  title: "Secret Name",
  content: "secret prompt",
  labels: ["Secret Name"],
  business: { identity: { type: "tavern" }, leadership: { role: "guard" } },
} as unknown as GeneratorOutput;
const project = captureGenerator(
  "business",
  { business: { genre: "Fantasy" } } as never,
  "Cyberpunk",
)!;
afterEach(() => resetActiveArtworkVocabulary());
function setup() {
  const post = vi.fn(async (_url: string, _opts: RequestInit) =>
    Response.json({ ok: true, protocolVersion: 4 }),
  );
  const enabled = vi.fn(async () => true);
  const catalogue = vi.fn(async (): Promise<[]> => []);
  const wait = vi.fn(async () => {});
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled,
    catalogue,
    wait,
    url: () => "https://worker.test",
  });
  const controller = new AbortController();
  const send = (run = {}) =>
    reporter.report(run, project(fake)!, controller.signal);
  return { send, controller, enabled, catalogue, post, wait };
}
it("submits final business subjects once per run without transmitting source text", async () => {
  const { send, post } = setup();
  const key = {};
  await Promise.all([send(key), send(key)]);
  expect(post).toHaveBeenCalledTimes(2);
  for (const [url, init] of post.mock.calls) {
    expect(url).toBe("https://worker.test/api/artwork-demand/v4");
    expect(init).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    expect(init.body).not.toMatch(/secret|prompt|business/i);
    expect(JSON.parse(String(init.body))).toMatchObject({
      requestedGenre: "fantasy",
      signalKind: "generated",
    });
  }
  await send();
  expect(post).toHaveBeenCalledTimes(4);
});
it("drops disabled, unavailable, aborted and ambiguous requests", async () => {
  const { send, enabled, catalogue, post, controller, wait } = setup();
  enabled.mockResolvedValueOnce(false);
  await send();
  catalogue.mockRejectedValueOnce(Error("offline"));
  await send();
  expect(post).not.toHaveBeenCalled();
  post
    .mockRejectedValueOnce(Error("lost"))
    .mockResolvedValueOnce(new Response(null, { status: 500 }));
  await send();
  expect(wait).not.toHaveBeenCalled();
  controller.abort();
  await send();
  expect(post).toHaveBeenCalledTimes(2);
});
it("backs off only confirmed pre-write failures, respecting revocation and the attempt limit", async () => {
  const { send, enabled, post, wait } = setup();
  post.mockImplementation(async () =>
    Response.json({ protocolVersion: 4, retryable: true }, { status: 503 }),
  );
  await send();
  expect(post).toHaveBeenCalledTimes(6);
  expect(wait).toHaveBeenCalledTimes(4);
  wait.mockImplementation(async () => {
    enabled.mockResolvedValue(false);
  });
  await send();
  expect(post).toHaveBeenCalledTimes(8);
});
it("checks eligibility again when metadata resolves and never replays ambiguous writes", async () => {
  const { send, post, catalogue, enabled, wait } = setup();
  catalogue.mockImplementationOnce(async () => {
    enabled.mockResolvedValue(false);
    return [];
  });
  await send();
  expect(post).not.toHaveBeenCalled();
  enabled.mockResolvedValue(true);
  post
    .mockResolvedValueOnce(
      Response.json({ protocolVersion: 3, retryable: true }, { status: 503 }),
    )
    .mockResolvedValueOnce(Response.json({ ok: true, protocolVersion: 3 }));
  const key = {};
  await send(key);
  await send(key);
  expect(post).toHaveBeenCalledTimes(2);
  expect(wait).not.toHaveBeenCalled();
});

it("reports with Do Not Track on but stops for Global Privacy Control and ineligible clients", () => {
  const staging = "https://staging.codexcryptica.com";
  const client = { onLine: true, webdriver: false, doNotTrack: "1" };
  expect(reportingAllowed(client, staging)).toBe(true);
  expect(
    reportingAllowed({ ...client, globalPrivacyControl: true }, staging),
  ).toBe(false);
  expect(reportingAllowed({ ...client, webdriver: true }, staging)).toBe(false);
  expect(reportingAllowed({ ...client, onLine: false }, staging)).toBe(false);
  expect(reportingAllowed(client, "https://example.com")).toBe(false);
});
it("names the active remote vocabulary in each report and never in a bundled one", async () => {
  const bundled = setup();
  await bundled.send();
  expect(bundled.post).toHaveBeenCalled();
  for (const [, init] of bundled.post.mock.calls)
    expect(JSON.parse(String(init.body))).not.toHaveProperty(
      "vocabularyVersion",
    );
  const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
  doc.label = "remote";
  doc.entries.push({ word: "kobold", facets: ["ancestry"], synonyms: [] });
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  setActiveArtworkVocabulary(compileArtworkVocabulary(doc));
  const remote = setup();
  await remote.send();
  expect(remote.post).toHaveBeenCalled();
  for (const [, init] of remote.post.mock.calls)
    expect(JSON.parse(String(init.body)).vocabularyVersion).toBe(
      doc.fingerprint,
    );
});

it("takes the catalogue version from the catalogue's readiness when it has one", async () => {
  const readiness = vi.fn(async () => null);
  const reporter = new GeneratorArtworkReporter({
    post: vi.fn(async () => Response.json({ ok: true })),
    enabled: async () => true,
    catalogue: async () => [],
    readiness,
    wait: async () => {},
    url: () => "https://worker.test",
  });
  await reporter.report({}, project(fake)!, new AbortController().signal);
  expect(readiness).toHaveBeenCalledOnce();
});

it("never rejects when the readiness cannot be read", async () => {
  const post = vi.fn(async () => Response.json({ ok: true }));
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled: async () => true,
    catalogue: async () => [],
    readiness: async () => {
      throw new Error("offline");
    },
    wait: async () => {},
    url: () => "https://worker.test",
  });
  await expect(
    reporter.report({}, project(fake)!, new AbortController().signal),
  ).resolves.toBeUndefined();
  expect(post).not.toHaveBeenCalled();
});
