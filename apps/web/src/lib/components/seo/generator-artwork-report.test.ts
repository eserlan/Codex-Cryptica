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

const npcOutput = {
  title: "Mara Venn",
  summary: "A guard.",
  lore: "",
  content: "Mara Venn guards the gate.",
  labels: ["Guard"],
  visualCues: ["female", "scarred", "hooded", "long hair"],
} as unknown as GeneratorOutput;
function candidateSetup(forms: Record<string, unknown> = {}) {
  const base = setup();
  const npcProject = captureGenerator(
    "npc",
    { npc: { theme: "Fantasy", role: "Guard", ...forms } } as never,
    "Fantasy",
  )!;
  const reporter = new GeneratorArtworkReporter({
    post: base.post,
    enabled: base.enabled,
    catalogue: base.catalogue,
    wait: base.wait,
    url: () => "https://worker.test",
  });
  return {
    ...base,
    sendNpc: (run = {}) =>
      reporter.report(run, npcProject(npcOutput)!, base.controller.signal),
  };
}
const candidateCalls = (post: ReturnType<typeof setup>["post"]) =>
  post.mock.calls.filter(([url]) => String(url).endsWith("/candidates"));

it("posts one candidate report with only the allowed keys, no credentials", async () => {
  const { sendNpc, post } = candidateSetup();
  const key = {};
  await Promise.all([sendNpc(key), sendNpc(key)]);
  const calls = candidateCalls(post);
  expect(calls).toHaveLength(1);
  const [url, init] = calls[0];
  expect(url).toBe("https://worker.test/api/artwork-demand/candidates");
  expect(JSON.parse(String(init.body))).toEqual({
    protocol: 1,
    type: "npc",
    requestedGenre: "fantasy",
    words: ["scarred", "hooded", "long-hair"],
    sources: ["visual-cue", "visual-cue", "visual-cue"],
  });
  expect(init).toMatchObject({
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
});

it("sends candidates even when the catalogue is unavailable", async () => {
  const { sendNpc, post, catalogue } = candidateSetup();
  catalogue.mockRejectedValue(Error("offline"));
  await sendNpc();
  expect(candidateCalls(post)).toHaveLength(1);
});

it("sends no candidates when disabled, aborted or the word was typed by the user", async () => {
  const off = candidateSetup();
  off.enabled.mockResolvedValue(false);
  await off.sendNpc();
  expect(off.post).not.toHaveBeenCalled();

  const aborted = candidateSetup();
  aborted.controller.abort();
  await aborted.sendNpc();
  expect(aborted.post).not.toHaveBeenCalled();

  const echoed = candidateSetup({
    campaignContext: "A scarred hooded veteran with long hair",
  });
  await echoed.sendNpc();
  expect(candidateCalls(echoed.post)).toHaveLength(0);
});

it("does not retry a rejected candidate report", async () => {
  for (const status of [429, 503]) {
    const { sendNpc, post, wait } = candidateSetup();
    post.mockImplementation(async (url: string) =>
      String(url).endsWith("/candidates")
        ? Response.json({ retryable: true, protocolVersion: 4 }, { status })
        : Response.json({ ok: true }),
    );
    await sendNpc();
    expect(candidateCalls(post)).toHaveLength(1);
    expect(wait).not.toHaveBeenCalled();
  }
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

it("omits sources for legacy callers passing candidates without candidateEntries", async () => {
  const { post, enabled, catalogue, wait, controller } = setup();
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled,
    catalogue,
    wait,
    url: () => "https://worker.test",
  });
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [],
      candidates: ["scarred"],
      candidateType: "npc",
    },
    controller.signal,
  );
  const calls = candidateCalls(post);
  expect(calls).toHaveLength(1);
  expect(JSON.parse(String(calls[0][1].body))).toEqual({
    protocol: 1,
    type: "npc",
    requestedGenre: "fantasy",
    words: ["scarred"],
  });
});

it("splits mixed structured npc and location visual-cue candidate batches into distinct subject posts", async () => {
  const { post, enabled, catalogue, wait, controller } = setup();
  const bizProject = captureGenerator(
    "business",
    { business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled,
    catalogue,
    wait,
    url: () => "https://worker.test",
  });
  await reporter.report(
    {},
    bizProject({
      ...npcOutput,
      labels: [],
      business: {
        identity: { type: "Guildhall" },
        leadership: { role: "Auditor" },
      },
      visualCues: ["obsidian"],
    } as never)!,
    controller.signal,
  );
  const payloads = candidateCalls(post).map(([, init]) =>
    JSON.parse(String(init.body)),
  );
  expect(payloads).toEqual([
    {
      protocol: 1,
      type: "npc",
      requestedGenre: "fantasy",
      words: ["auditor"],
      sources: ["role"],
    },
    {
      protocol: 1,
      type: "location",
      requestedGenre: "fantasy",
      words: ["obsidian"],
      sources: ["visual-cue"],
    },
  ]);
});

it("never posts character names leaked into one-shot or business role fields", async () => {
  const { post, enabled, catalogue, wait, controller } = setup();
  const oneShotProject = captureGenerator(
    "one-shot-adventure-generator",
    { oneShot: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled,
    catalogue,
    wait,
    url: () => "https://worker.test",
  });
  await reporter.report(
    {},
    oneShotProject({
      ...npcOutput,
      labels: [],
      visualCues: [],
      content: "They spoke to Kestrel before entering.",
      oneShot: {
        npcs: [
          { name: "Mira", role: "Mira" },
          { name: "Dorian", role: "Kestrel" },
        ],
      },
    } as never)!,
    controller.signal,
  );
  expect(candidateCalls(post)).toHaveLength(0);
});

it("gates npcIdentity behind identityEnabled and strips it when disabled or revoked before retry", async () => {
  const npcIdentityProject = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Fantasy",
        role: "Guard",
        nationality: "Filipino",
      },
      curatedSelections: { npc: { role: true, nationality: true } },
    } as never,
    "Fantasy",
  )!;
  const batch = npcIdentityProject(npcOutput)!;

  // 1. Default (identityEnabled omitted -> false): demand sends without npcIdentity.
  const defaultBase = setup();
  const defaultReporter = new GeneratorArtworkReporter({
    post: defaultBase.post,
    enabled: defaultBase.enabled,
    catalogue: defaultBase.catalogue,
    wait: defaultBase.wait,
    url: () => "https://worker.test",
  });
  await defaultReporter.report({}, batch, defaultBase.controller.signal);
  const v4CallsDefault = defaultBase.post.mock.calls.filter(([url]) =>
    String(url).endsWith("/v4"),
  );
  expect(v4CallsDefault).toHaveLength(1);
  expect(JSON.parse(String(v4CallsDefault[0]![1].body))).not.toHaveProperty(
    "npcIdentity",
  );

  // 2. identityEnabled=true includes npcIdentity, and revocation before retry strips it.
  let allowIdentity = true;
  let v4Attempts = 0;
  const gatedPost = vi.fn(async (url: string, _init: RequestInit) => {
    if (String(url).endsWith("/v4") && v4Attempts++ === 0) {
      return Response.json(
        { protocolVersion: 4, retryable: true },
        { status: 503 },
      );
    }
    return Response.json({ ok: true, protocolVersion: 4 });
  });
  const gatedWait = vi.fn(async () => {
    allowIdentity = false;
  });
  const gatedReporter = new GeneratorArtworkReporter({
    post: gatedPost,
    enabled: async () => true,
    identityEnabled: async () => allowIdentity,
    catalogue: async () => [],
    wait: gatedWait,
    url: () => "https://worker.test",
  });
  await gatedReporter.report({}, batch, new AbortController().signal);
  const v4Retries = gatedPost.mock.calls.filter(([url]) =>
    String(url).endsWith("/v4"),
  );
  expect(v4Retries).toHaveLength(2);
  expect(JSON.parse(String(v4Retries[0]![1].body)).npcIdentity).toEqual({
    version: 1,
    nationality: { status: "explicit", values: ["filipino"] },
    culturalHeritage: { status: "unspecified", values: [] },
    complexion: { status: "unspecified", value: null },
    hairColour: { status: "unspecified", values: [] },
    hairTexture: { status: "unspecified", value: null },
  });
  expect(JSON.parse(String(v4Retries[1]![1].body))).not.toHaveProperty(
    "npcIdentity",
  );
});
