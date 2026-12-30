import { describe, expect, it, vi } from "vitest";
import {
  RuntimeConfigResponseSchema,
  RuntimeConfigUpdateResponseSchema,
} from "../../../../../packages/schema/src/admin-runtime-config";
import { AdminAuditEntrySchema } from "../../../../../packages/schema/src/admin-moderation";
import type { AdminArtworkEnv } from "../admin-artwork-http";
import { handleAdminArtworkGenerate } from "../admin-artwork";
import { handleAdminRoutes } from "../admin-routes";
import type { Env } from "../env";
import { handleFeatureFlagsRequest } from "../feature-flags";
import { readRuntimeVariables } from "../runtime-variables";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";

function fakeKV(seed: Record<string, string> = {}) {
  const store = new Map<string, { value: string; metadata: unknown }>(
    Object.entries(seed).map(([key, value]) => [
      key,
      { value, metadata: null },
    ]),
  );
  return {
    store,
    get: async (key: string) => store.get(key)?.value ?? null,
    getWithMetadata: vi.fn(
      async (key: string) => store.get(key) ?? { value: null, metadata: null },
    ),
    put: vi.fn(
      async (key: string, value: string, options?: { metadata?: unknown }) => {
        store.set(key, { value, metadata: options?.metadata ?? null });
      },
    ),
  };
}

function makeEnv(kv: unknown = fakeKV()) {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: "openai-key",
    FEATURE_FLAGS: kv,
  } as AdminArtworkEnv & { BUCKET: Bucket };
}

async function call(
  env: AdminArtworkEnv,
  method: string,
  path = "",
  json?: unknown,
  auth = ADMIN_TOKEN,
) {
  const url = new URL(`https://example.test/api/admin/config${path}`);
  const response = await handleAdminRoutes(
    new Request(url, {
      method,
      headers: { Authorization: `Bearer ${auth}` },
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
    env,
    url.pathname,
  );
  return { status: response!.status, body: (await response!.json()) as any };
}

const audits = (env: { BUCKET: Bucket }) =>
  [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, value]) =>
      AdminAuditEntrySchema.parse(JSON.parse(String(value.body))),
    );

const edit = (value: unknown, over: object = {}) => ({
  value,
  overrides: {},
  updatedAt: null,
  ...over,
});

describe("GET /api/admin/config", () => {
  it("lists every setting with the stored overrides per environment", async () => {
    const env = makeEnv(
      fakeKV({
        "flags:prod": JSON.stringify({ adventureArtwork: true, gone: true }),
        "vars:staging": JSON.stringify({
          feedbackHourlyLimit: 9,
          feedbackDailyLimit: 9999,
        }),
      }),
    );
    const { status, body } = await call(env, "GET");
    expect(status).toBe(200);
    const parsed = RuntimeConfigResponseSchema.parse(body);
    expect(parsed.settings.map((s) => s.name)).toEqual([
      "adventureArtwork",
      "artworkDemandTelemetry",
      "artworkCueInspector",
      "npcAncestryConflicts",
      "chatBridge",
      "chatBridgeMultiVault",
      "artworkImageModel",
      "feedbackHourlyLimit",
      "feedbackDailyLimit",
      "extraAvoidedNames",
    ]);
    expect(parsed.environments.prod.flags.overrides).toEqual({
      adventureArtwork: true,
    });
    expect(parsed.environments.staging.variables.overrides).toEqual({
      feedbackHourlyLimit: 9,
    });
  });

  it("answers 404 for a wrong token and 503 when KV is missing or failing", async () => {
    expect((await call(makeEnv(), "GET", "", undefined, "wrong")).status).toBe(
      404,
    );
    const missing = makeEnv();
    delete missing.FEATURE_FLAGS;
    expect((await call(missing, "GET")).status).toBe(503);
    const kv = fakeKV();
    kv.getWithMetadata.mockRejectedValue(new Error("KV down"));
    expect((await call(makeEnv(kv), "GET")).status).toBe(503);
  });
});

describe("PUT /api/admin/config/{env}/{kind}/{name}", () => {
  it("saves a flag for one environment, which /api/flags then serves, and logs it", async () => {
    const env = makeEnv();
    const { status, body } = await call(
      env,
      "PUT",
      "/staging/flags/npcAncestryConflicts",
      edit(true),
    );
    expect(status).toBe(200);
    expect(RuntimeConfigUpdateResponseSchema.parse(body).overrides).toEqual({
      npcAncestryConflicts: true,
    });

    const served = async (name: string) => {
      const response = await handleFeatureFlagsRequest(
        new Request(`https://example.test/api/flags?env=${name}`),
        env as unknown as Env,
      );
      return ((await response.json()) as any).flags.npcAncestryConflicts;
    };
    expect(await served("staging")).toBe(true);
    expect(await served("prod")).toBe(false);
    expect(audits(env)).toMatchObject([
      {
        action: "config.flag",
        target: { kind: "config", id: "staging/npcAncestryConflicts" },
        change: { from: "false", to: "true" },
      },
    ]);
  });

  it("toggles artworkCueInspector in staging without affecting prod and resets to default", async () => {
    const env = makeEnv();
    const enable = await call(
      env,
      "PUT",
      "/staging/flags/artworkCueInspector",
      edit(true),
    );
    expect(enable.status).toBe(200);
    expect(
      RuntimeConfigUpdateResponseSchema.parse(enable.body).overrides,
    ).toEqual({
      artworkCueInspector: true,
    });

    const readFlag = async (envName: "staging" | "prod") => {
      const response = await handleFeatureFlagsRequest(
        new Request(`https://example.test/api/flags?env=${envName}`),
        env as unknown as Env,
      );
      return ((await response.json()) as any).flags.artworkCueInspector;
    };

    expect(await readFlag("staging")).toBe(true);
    expect(await readFlag("prod")).toBe(false);

    const reset = await call(
      env,
      "PUT",
      "/staging/flags/artworkCueInspector",
      edit(null, {
        overrides: enable.body.overrides,
        updatedAt: enable.body.updatedAt,
      }),
    );
    expect(reset.status).toBe(200);
    expect(reset.body.overrides).toEqual({});
    expect(await readFlag("staging")).toBe(false);
    expect(audits(env).map((entry) => entry.change)).toEqual([
      { from: "false", to: "true" },
      { from: "true", to: "false" },
    ]);
  });

  it("keeps the caller's other values even when KV still serves an old copy", async () => {
    const kv = fakeKV();
    kv.getWithMetadata.mockResolvedValue({ value: null, metadata: null });
    const env = makeEnv(kv);
    const first = await call(
      env,
      "PUT",
      "/prod/flags/adventureArtwork",
      edit(true),
    );
    const second = await call(env, "PUT", "/prod/flags/npcAncestryConflicts", {
      value: true,
      ...first.body,
    });
    expect(second.body.overrides).toEqual({
      adventureArtwork: true,
      npcAncestryConflicts: true,
    });
  });

  it("refuses a save from a page loaded before a newer change", async () => {
    const env = makeEnv();
    await call(env, "PUT", "/prod/flags/adventureArtwork", edit(true));
    const stale = await call(
      env,
      "PUT",
      "/prod/flags/npcAncestryConflicts",
      edit(true),
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("CONFIG_CHANGED");
    expect(await env.FEATURE_FLAGS!.get("flags:prod")).toBe(
      '{"adventureArtwork":true}',
    );
  });

  it("returns a setting to its default with null", async () => {
    const env = makeEnv(
      fakeKV({ "vars:prod": JSON.stringify({ feedbackDailyLimit: 40 }) }),
    );
    const { body } = await call(
      env,
      "PUT",
      "/prod/variables/feedbackDailyLimit",
      edit(null, { overrides: { feedbackDailyLimit: 40 } }),
    );
    expect(body.overrides).toEqual({});
    expect(audits(env)[0]).toMatchObject({
      action: "config.variable",
      change: { from: "40", to: "20" },
    });
  });

  it.each([
    ["flags/adventureArtwork", "true"],
    ["flags/adventureArtwork", 1],
    ["variables/feedbackHourlyLimit", 0],
    ["variables/feedbackHourlyLimit", 51],
    ["variables/feedbackHourlyLimit", 2.5],
    ["variables/feedbackHourlyLimit", "5"],
    ["variables/artworkImageModel", "gpt-image-1"],
    ["variables/artworkImageModel", ""],
    ["variables/artworkImageModel", undefined],
    ["variables/artworkImageModel", "x".repeat(5000)],
  ])("rejects %s = %j without writing", async (path, value) => {
    const kv = fakeKV();
    const env = makeEnv(kv);
    const { status } = await call(env, "PUT", `/prod/${path}`, edit(value));
    expect(status).toBe(400);
    expect(kv.put).not.toHaveBeenCalled();
    expect(audits(env)).toEqual([]);
  });

  it.each([
    "/dev/flags/adventureArtwork",
    "/prod/secrets/adventureArtwork",
    "/prod/flags/unknownFlag",
    "/prod/flags/toString",
    "/prod/flags",
    "/prod/flags/adventureArtwork/extra",
  ])("answers 404 for %s", async (path) => {
    expect((await call(makeEnv(), "PUT", path, edit(true))).status).toBe(404);
  });

  it("reports a failed write and does not log it", async () => {
    const kv = fakeKV();
    kv.put.mockRejectedValue(new Error("429"));
    const env = makeEnv(kv);
    const { status } = await call(
      env,
      "PUT",
      "/prod/flags/adventureArtwork",
      edit(true),
    );
    expect(status).toBe(503);
    expect(audits(env)).toEqual([]);
  });

  it("says so when the change was saved but could not be logged", async () => {
    const env = makeEnv();
    vi.spyOn(env.BUCKET, "put").mockRejectedValue(new Error("R2 down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { status, body } = await call(
      env,
      "PUT",
      "/prod/flags/adventureArtwork",
      edit(true),
    );
    expect(status).toBe(200);
    expect(body.auditFailed).toBe(true);
  });
});

describe("runtime variables", () => {
  it("falls back to defaults for missing, malformed, invalid and failing values", async () => {
    const defaults = {
      artworkImageModel: "gpt-image-2",
      feedbackHourlyLimit: 5,
      feedbackDailyLimit: 20,
      extraAvoidedNames: [],
    };
    for (const raw of [
      "{",
      "null",
      "[]",
      '{"feedbackHourlyLimit":-1}',
      '{"extraAvoidedNames":"Bram"}',
      '{"extraAvoidedNames":["bad\\nname"]}',
      '{"extraAvoidedNames":["Pell","pell"]}',
      JSON.stringify({
        extraAvoidedNames: Array.from(
          { length: 41 },
          (_, i) =>
            `Name${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
        ),
      }),
    ]) {
      expect(
        await readRuntimeVariables(
          { FEATURE_FLAGS: fakeKV({ "vars:prod": raw }) },
          "prod",
        ),
      ).toEqual(defaults);
    }
    expect(await readRuntimeVariables({}, "prod")).toEqual(defaults);
    const failing = { get: () => Promise.reject(new Error("KV down")) };
    expect(
      await readRuntimeVariables({ FEATURE_FLAGS: failing }, "prod"),
    ).toEqual(defaults);
  });

  it("uses the saved image model for artwork and reports it back", async () => {
    const env = makeEnv();
    await call(
      env,
      "PUT",
      "/prod/variables/artworkImageModel",
      edit("gpt-image-2.6-flare"),
    );
    const fetchImpl = vi.fn(
      async (_url: unknown, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }] })),
    );
    const response = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: "A quiet mill by a river at dusk.",
          orientation: "landscape",
          quality: "medium",
          proposalKey: "environment|mill",
        }),
      }),
      env,
      fetchImpl as unknown as typeof fetch,
    );
    expect(((await response.json()) as any).model).toBe("gpt-image-2.6-flare");
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).model).toBe(
      "gpt-image-2.6-flare",
    );
  });

  it("saves extraAvoidedNames per environment, logs formatted changes, deletes [] overrides, and excludes vars from /api/flags", async () => {
    const env = makeEnv();
    const initial = ["Bram", "Oakhill-West", "D'Arcy", "High Harbor"];
    const first = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit(initial),
    );
    expect(first.status).toBe(200);
    expect(first.body.overrides).toEqual({ extraAvoidedNames: initial });
    expect(await readRuntimeVariables(env, "staging")).toMatchObject({
      extraAvoidedNames: initial,
    });
    expect(await readRuntimeVariables(env, "prod")).toMatchObject({
      extraAvoidedNames: [],
    });

    const cleared = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit([], {
        overrides: first.body.overrides,
        updatedAt: first.body.updatedAt,
      }),
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.overrides).toEqual({});
    expect(await env.FEATURE_FLAGS!.get("vars:staging")).toBe("{}");

    const readded = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit(["Bram"], {
        overrides: cleared.body.overrides,
        updatedAt: cleared.body.updatedAt,
      }),
    );
    const reset = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit(null, {
        overrides: readded.body.overrides,
        updatedAt: readded.body.updatedAt,
      }),
    );
    expect(reset.status).toBe(200);
    expect(reset.body.overrides).toEqual({});

    expect(audits(env).map((entry) => entry.change)).toEqual([
      { from: "none", to: "Bram, Oakhill-West, D'Arcy, High Harbor" },
      { from: "Bram, Oakhill-West, D'Arcy, High Harbor", to: "none" },
      { from: "none", to: "Bram" },
      { from: "Bram", to: "none" },
    ]);

    for (const flagEnv of ["staging", "prod"]) {
      const flagsResp = await handleFeatureFlagsRequest(
        new Request(`https://example.test/api/flags?env=${flagEnv}`),
        env as unknown as Env,
      );
      const flagsBody = (await flagsResp.json()) as Record<string, unknown>;
      expect(JSON.stringify(flagsBody)).not.toContain("extraAvoidedNames");
      expect(JSON.stringify(flagsBody)).not.toContain("vars:");
    }
  });

  it("saves and audits a maximum-size 40x40 extraAvoidedNames list and rejects >16KB bodies with 413", async () => {
    const env = makeEnv();
    const maxList = Array.from({ length: 40 }, (_, i) => {
      const tag = `${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
      return `${"A".repeat(38)}${tag}`;
    });
    const res = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit(maxList),
    );
    expect(res.status).toBe(200);
    expect(res.body.auditFailed).toBeUndefined();
    expect(res.body.overrides.extraAvoidedNames).toEqual(maxList);
    expect(audits(env)[0].change).toEqual({
      from: "none",
      to: maxList.join(", "),
    });

    const tooLarge = await call(
      env,
      "PUT",
      "/staging/variables/extraAvoidedNames",
      edit([`${"A".repeat(17_000)}`]),
    );
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error.code).toBe("REQUEST_TOO_LARGE");
    expect(tooLarge.body.error.message).toContain("too large");
  });

  it.each([
    [
      Array.from(
        { length: 41 },
        (_, i) =>
          `Name${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`,
      ),
    ],
    [["A".repeat(41)]],
    [["Pell\nRusk"]],
    [["Pell\u0000"]],
    [["Rusk, Pell"]],
    [["<Rusk>"]],
    [["Rusk1"]],
    [["  "]],
    [[""]],
    [["-Rusk"]],
    [["Rusk-"]],
    [["'Rusk"]],
    [["Rusk'"]],
    [[" Rusk"]],
    [["Rusk "]],
    [["Rusk  Pell"]],
    [["Rusk--Pell"]],
    [["D''Arcy"]],
    [["Élodie"]],
    [["Pell", "pell"]],
    ["Bram"],
    [[123]],
  ])(
    "rejects invalid extraAvoidedNames %j with 400 and clear message without writing KV or audit",
    async (badValue) => {
      const kv = fakeKV();
      const env = makeEnv(kv);
      const { status, body } = await call(
        env,
        "PUT",
        "/staging/variables/extraAvoidedNames",
        edit(badValue),
      );
      expect(status).toBe(400);
      expect(body.error.code).toBe("INVALID_VALUE");
      expect(body.error.message).not.toBe(
        "That value is not allowed for this setting.",
      );
      expect(kv.put).not.toHaveBeenCalled();
      expect(audits(env)).toEqual([]);
    },
  );
});
