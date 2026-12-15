import { describe, expect, it, vi } from "vitest";
import type { AdminArtworkEnv } from "../admin-artwork";
import { NON_NPC_PROMPT_VERSION } from "../../../../../packages/schema/src/admin-artwork";
import {
  MAX_PROMPT_ENHANCE_ATTEMPTS,
  MAX_PROMPT_ENHANCE_BODY_BYTES,
  PROMPT_ENHANCE_PRIMARY_TIMEOUT_MS,
  PROMPT_ENHANCE_TIMEOUT_MS,
  buildNonNpcPromptMessages,
  enhanceNonNpcPrompt,
  handleAdminArtworkPrompt,
  validateEnhancedNonNpcPrompt,
} from "../admin-artwork-prompt";
import { handleAdminRoutes } from "../admin-routes";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";
const OPENAI_KEY = "sk-test-openai";
const GEMINI_KEY = "gemini-test-key";

const MONSTER_CANDIDATE = {
  key: "gap:monster-basilisk",
  type: "monster" as const,
  genre: "fantasy",
  primaryCues: ["basilisk", "cave-stalker"],
  settingCues: ["limestone-cavern"],
  moodCues: ["menacing"],
  timeCues: ["underground"],
  excludes: ["modern-tech", "wings"],
};

const LOCATION_CANDIDATE = {
  key: "gap:loc-crypt",
  type: "location" as const,
  genre: "horror",
  primaryCues: ["sunken-crypt"],
  settingCues: ["flooded-catacombs"],
  moodCues: ["dread"],
  timeCues: ["midnight"],
  excludes: ["daylight"],
};

const VALID_MONSTER_PROMPT =
  "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: An eight-legged stone-scaled basilisk crouching low across wet limestone cavern ledges, jagged dorsal spines, pale mineral-crusted hide, forked tongue tasting damp air, surrounded by fractured stalagmites and mossy rubble, dim bioluminescent rim light and deep shadow. Cohesive fantasy palette. No text, watermarks, borders or UI.";

const VALID_LOCATION_PROMPT =
  "Painterly tabletop RPG environment illustration, wide 16:9 composition: A flooded sunken crypt carved beneath mossy limestone vaults, waist-deep black water reflecting flickering iron sconces, half-submerged sarcophagi in the foreground, towering cracked pillars receding into mist at midnight, oppressive dread and chill damp atmosphere. Cohesive horror palette. No text, watermarks, borders or UI.";

function makeEnv(overrides: Partial<AdminArtworkEnv> = {}) {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: OPENAI_KEY,
    GEMINI_API_KEY: GEMINI_KEY,
    ...overrides,
  } as AdminArtworkEnv & { BUCKET: Bucket };
}

function openAiPromptResponse(prompt: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ prompt }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 20 },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function geminiPromptResponse(prompt: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      candidates: [
        { content: { parts: [{ text: JSON.stringify({ prompt }) }] } },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function auditActions(env: { BUCKET: Bucket }) {
  return [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .flatMap(([, entry]) =>
      String(entry.body)
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line)),
    );
}

describe("admin non-NPC artwork prompt enhancement (#5983)", () => {
  it("builds type-specific prompts without NPC identity boilerplate", () => {
    const monsterMsgs = buildNonNpcPromptMessages(MONSTER_CANDIDATE);
    expect(monsterMsgs[0]?.content).toContain("3:4 portrait");
    expect(monsterMsgs[0]?.content).toContain("full-body silhouette");
    expect(monsterMsgs[0]?.content).not.toMatch(
      /apparentAge|faceMorphology|diversity/i,
    );
    expect(monsterMsgs[1]?.content).toContain("Excluded motifs");
    expect(monsterMsgs[1]?.content).toContain("modern tech, wings");

    for (const type of ["location", "scene", "atmosphere"] as const) {
      const msgs = buildNonNpcPromptMessages({
        ...LOCATION_CANDIDATE,
        type,
        currentPrompt: "Manual operator draft of a misty cliff.",
        promptEdited: true,
      });
      expect(msgs[0]?.content).toContain("16:9 composition");
      expect(msgs[1]?.content).toContain("Operator draft to refine");
      expect(msgs[1]?.content).toContain(
        "Manual operator draft of a misty cliff.",
      );
    }
  });

  it("validates framing, length, exclusions, and suffix rules", () => {
    expect(
      validateEnhancedNonNpcPrompt(
        { prompt: VALID_MONSTER_PROMPT },
        MONSTER_CANDIDATE,
      ),
    ).toEqual({ ok: true, prompt: VALID_MONSTER_PROMPT });

    expect(
      validateEnhancedNonNpcPrompt(
        { prompt: VALID_LOCATION_PROMPT },
        LOCATION_CANDIDATE,
      ),
    ).toEqual({ ok: true, prompt: VALID_LOCATION_PROMPT });

    // Rejects wrong framing
    expect(
      validateEnhancedNonNpcPrompt(
        { prompt: VALID_LOCATION_PROMPT },
        MONSTER_CANDIDATE,
      ).ok,
    ).toBe(false);
    expect(
      validateEnhancedNonNpcPrompt(
        { prompt: VALID_MONSTER_PROMPT },
        LOCATION_CANDIDATE,
      ).ok,
    ).toBe(false);

    // Rejects short prompt, missing suffix, excluded motif leak, NPC key leak, filler
    for (const bad of [
      "Too short 3:4. No text, watermarks, borders or UI.",
      VALID_MONSTER_PROMPT.replace(
        "No text, watermarks, borders or UI.",
        "End.",
      ),
      VALID_MONSTER_PROMPT.replace("dorsal spines", "leathery wings"),
      VALID_MONSTER_PROMPT.replace("dorsal spines", "modern tech implants"),
      VALID_MONSTER_PROMPT.replace("dorsal spines", "placeholder spines"),
      VALID_MONSTER_PROMPT.replace("dorsal spines", "apparentAge detail"),
    ]) {
      expect(
        validateEnhancedNonNpcPrompt({ prompt: bad }, MONSTER_CANDIDATE).ok,
      ).toBe(false);
    }
  });

  it("enhances via luna-fast and records metadata-only artwork.prompt audit entry", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(async () =>
      openAiPromptResponse(VALID_MONSTER_PROMPT),
    );

    const res = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/prompt", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...MONSTER_CANDIDATE, reviewer: "Mira Voss" }),
      }),
      env,
      "/api/admin/artwork/prompt",
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({
      status: "ready",
      prompt: VALID_MONSTER_PROMPT,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const entries = auditActions(env);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "artwork.prompt",
      target: { kind: "artwork", id: MONSTER_CANDIDATE.key },
      actor: "Mira Voss",
    });
    expect(JSON.stringify(entries[0])).not.toContain("cave-stalker");
    expect(JSON.stringify(entries[0])).not.toContain("eight-legged");
    expect(JSON.stringify(entries[0])).not.toContain("stalagmites");
  });

  it("retries once on semantic validation failure before accepting repaired prompt", async () => {
    const env = makeEnv();
    const badPrompt = VALID_MONSTER_PROMPT.replace("dorsal spines", "wings");
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(openAiPromptResponse(badPrompt))
      .mockResolvedValueOnce(openAiPromptResponse(VALID_MONSTER_PROMPT));

    const result = await enhanceNonNpcPrompt(MONSTER_CANDIDATE, env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      status: "ready",
      prompt: VALID_MONSTER_PROMPT,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_PROMPT_ENHANCE_ATTEMPTS);
  });

  it("falls back from luna-fast to gemini-flash-lite on primary error or primary timeout", async () => {
    const env = makeEnv();
    const errorFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("openai.com")) {
        return new Response("upstream error", { status: 502 });
      }
      return geminiPromptResponse(VALID_LOCATION_PROMPT);
    });

    const errResult = await enhanceNonNpcPrompt(LOCATION_CANDIDATE, env, {
      fetchImpl: errorFetch as unknown as typeof fetch,
    });
    expect(errResult).toEqual({
      status: "ready",
      prompt: VALID_LOCATION_PROMPT,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "llm",
        model: "gemini-flash-lite",
      },
    });

    vi.useFakeTimers();
    try {
      const timeoutFetch = vi.fn(
        (url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            if (String(url).includes("openai.com")) {
              init?.signal?.addEventListener("abort", () => {
                reject(
                  init.signal?.reason ??
                    new DOMException("Timeout", "TimeoutError"),
                );
              });
              return;
            }
            resolve(geminiPromptResponse(VALID_LOCATION_PROMPT));
          }),
      );
      const pending = enhanceNonNpcPrompt(LOCATION_CANDIDATE, env, {
        fetchImpl: timeoutFetch as unknown as typeof fetch,
      });
      await vi.advanceTimersByTimeAsync(PROMPT_ENHANCE_PRIMARY_TIMEOUT_MS);
      const result = await pending;
      expect(result).toEqual({
        status: "ready",
        prompt: VALID_LOCATION_PROMPT,
        meta: {
          promptVersion: NON_NPC_PROMPT_VERSION,
          source: "llm",
          model: "gemini-flash-lite",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns fallback when unconfigured, timed out, or validation fails twice", async () => {
    expect(
      await enhanceNonNpcPrompt(
        MONSTER_CANDIDATE,
        makeEnv({
          OPENAI_API_KEY: undefined,
          GEMINI_API_KEY: undefined,
        }),
      ),
    ).toEqual({
      status: "fallback",
      prompt: null,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: "unconfigured",
      },
    });

    const env = makeEnv();
    const badAlways = vi.fn(async () => openAiPromptResponse("too short"));
    expect(
      await enhanceNonNpcPrompt(MONSTER_CANDIDATE, env, {
        fetchImpl: badAlways as unknown as typeof fetch,
      }),
    ).toEqual({
      status: "fallback",
      prompt: null,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: "validation-failed",
      },
    });

    vi.useFakeTimers();
    try {
      const stalled = vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(
                init.signal?.reason ??
                  new DOMException("Timeout", "TimeoutError"),
              );
            });
          }),
      );
      const pending = handleAdminArtworkPrompt(
        new Request("https://example.test/api/admin/artwork/prompt", {
          method: "POST",
          body: JSON.stringify(MONSTER_CANDIDATE),
        }),
        env,
        stalled as unknown as typeof fetch,
      );
      await vi.advanceTimersByTimeAsync(PROMPT_ENHANCE_TIMEOUT_MS);
      const res = await pending;
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        status: "fallback",
        prompt: null,
        meta: {
          promptVersion: NON_NPC_PROMPT_VERSION,
          source: "fallback",
          fallbackReason: "timeout",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects invalid payloads, oversized bodies, rate limits, and handles cancellation", async () => {
    const env = makeEnv();

    const oversized = await handleAdminArtworkPrompt(
      new Request("https://example.test/api/admin/artwork/prompt", {
        method: "POST",
        body: "x".repeat(MAX_PROMPT_ENHANCE_BODY_BYTES + 1),
      }),
      env,
    );
    expect(oversized.status).toBe(413);

    const invalid = await handleAdminArtworkPrompt(
      new Request("https://example.test/api/admin/artwork/prompt", {
        method: "POST",
        body: JSON.stringify({ ...MONSTER_CANDIDATE, type: "npc" }),
      }),
      env,
    );
    expect(invalid.status).toBe(400);

    const limitedEnv = makeEnv({
      ADMIN_ARTWORK_GENERATE_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: false })),
      },
    });
    const limited = await handleAdminArtworkPrompt(
      new Request("https://example.test/api/admin/artwork/prompt", {
        method: "POST",
        body: JSON.stringify(MONSTER_CANDIDATE),
      }),
      limitedEnv,
    );
    expect(limited.status).toBe(429);

    const controller = new AbortController();
    controller.abort();
    const aborted = await handleAdminArtworkPrompt(
      new Request("https://example.test/api/admin/artwork/prompt", {
        method: "POST",
        body: JSON.stringify(MONSTER_CANDIDATE),
        signal: controller.signal,
      }),
      env,
    );
    expect(aborted.status).toBe(499);
  });

  it("keeps authoritative monster anatomy separate, validates count/placement/limb contradictions, and triggers bounded repair (#6002)", async () => {
    const mirageCandidate = {
      key: "gap:mirage-cantor",
      type: "monster" as const,
      genre: "fantasy",
      primaryCues: [
        "chimera",
        "large",
        "quadruped",
        "three-heads-total",
        "lioness-main-head",
        "ibex-shoulder-head",
        "serpent-headed-tail",
        "feline-forebody",
        "split-hind-hooves",
        "pale-feathered-spine",
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
      ],
      requiredAnatomyCues: [
        "chimera",
        "large",
        "quadruped",
        "three-heads-total",
        "lioness-main-head",
        "ibex-shoulder-head",
        "serpent-headed-tail",
        "feline-forebody",
        "split-hind-hooves",
        "pale-feathered-spine",
      ],
      preferredCues: ["tawny-fur", "pebbled-flanks", "heat-shimmer", "sapient"],
      settingCues: ["desert"],
      moodCues: [],
      timeCues: [],
      excludes: ["wings"],
    };

    const msgs = buildNonNpcPromptMessages(mirageCandidate);
    expect(msgs[0]?.content).toContain("authoritative");
    expect(msgs[1]?.content).toContain("Required anatomy (authoritative):");
    expect(msgs[1]?.content).toContain("Preferred traits & effects:");

    const validMiragePrompt =
      "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: A large sapient desert chimera standing alert on sunlit sandstone, feline forebody with tawny fur and pebbled flanks, cloven hind hooves planted firmly in sand, a pale feathered spine along its back, three heads in total — a lioness main head, an ibex head emerging from its shoulder, and a snake-headed tail — framed by subtle heat shimmer. Cohesive fantasy palette. No text, watermarks, borders or UI.";
    expect(
      validateEnhancedNonNpcPrompt(
        { prompt: validMiragePrompt },
        mirageCandidate,
      ),
    ).toEqual({ ok: true, prompt: validMiragePrompt });

    // Counterexample table of objectively contradictory / incomplete monster prompts
    const badMiragePrompts = [
      // Wrong head count (4 instead of 3)
      validMiragePrompt.replace("three heads in total", "four heads in total"),
      // Relocated ibex horns onto lioness head
      validMiragePrompt.replace(
        "a lioness main head, an ibex head emerging from its shoulder",
        "a horned lioness main head with curved ibex horns, a second shoulder head",
      ),
      // Wrong hind foot anatomy
      validMiragePrompt.replace("cloven hind hooves", "heavy feline hind paws"),
      // Omitted pale feathered spine
      validMiragePrompt.replace("a pale feathered spine along its back, ", ""),
      // Wrong body plan (serpentine instead of quadruped)
      validMiragePrompt.replace("feline forebody", "serpentine legless body"),
      // Winged contradiction when wingless required
      validMiragePrompt,
    ];
    for (const bad of badMiragePrompts.slice(0, 5)) {
      expect(
        validateEnhancedNonNpcPrompt({ prompt: bad }, mirageCandidate).ok,
      ).toBe(false);
    }
    expect(
      validateEnhancedNonNpcPrompt(
        {
          prompt: validMiragePrompt.replace(
            "tawny fur",
            "tawny fur and feathered wings",
          ),
        },
        {
          ...mirageCandidate,
          requiredAnatomyCues: [
            ...mirageCandidate.requiredAnatomyCues,
            "wingless",
          ],
          excludes: [],
        },
      ).ok,
    ).toBe(false);

    // Worker-side classification fallback + single repair loop when caller omits requiredAnatomyCues
    const {
      requiredAnatomyCues: _r,
      preferredCues: _p,
      ...flatCandidate
    } = mirageCandidate;
    const env = makeEnv();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(openAiPromptResponse(badMiragePrompts[0]))
      .mockResolvedValueOnce(openAiPromptResponse(validMiragePrompt));
    const repaired = await enhanceNonNpcPrompt(flatCandidate, env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(repaired).toEqual({
      status: "ready",
      prompt: validMiragePrompt,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
