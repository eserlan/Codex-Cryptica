import { describe, expect, it, vi } from "vitest";
import type {
  GeneratedDraft,
  GenerationEvent,
  GeneratorRunRequest,
} from "generator-engine";
import { CampaignGeneration } from "./campaign-generation.svelte";

const draft: GeneratedDraft = {
  title: "Harbour",
  summary: "A harbour",
  lore: "Secret",
  labels: [],
  entityType: "location",
  sourceGeneratorId: "settlement",
  templateApplied: false,
};
const request = {
  generatorId: "settlement" as const,
  options: {},
  useAI: true,
};
const policy = () => ({ isEnabled: true, isAvailable: true });
type Event = GenerationEvent | { type: "draft"; draft: GeneratedDraft };

function setup(events: Event[] = [{ type: "draft", draft }]) {
  const deps = {
    requestBuilder: {
      build: vi.fn(async () => request as GeneratorRunRequest),
    },
    service: {
      generateDraftStream: vi.fn(async function* () {
        yield* events;
      }),
    },
    publishGeneratedCapture: vi.fn(),
    clock: { now: () => 123 },
  };
  const state = new CampaignGeneration(
    deps as unknown as ConstructorParameters<typeof CampaignGeneration>[0],
  );
  return { state, deps };
}

describe("campaign generation lifecycle", () => {
  it("accumulates partial JSON and string fields, clearing them for the next phase", async () => {
    const { state, deps } = setup();
    deps.service.generateDraftStream.mockImplementation(async function* () {
      yield { type: "delta", text: '{"title":"Har' };
      yield { type: "delta", text: 'bour"}' };
      expect(state.streamedFields.title).toBe("Harbour");
      yield { type: "field", key: "summary", value: "Preview" };
      yield { type: "field", key: "ignored", value: 42 };
      expect(state.streamedFields).toEqual({
        title: "Harbour",
        summary: "Preview",
      });
      yield { type: "phase", label: "Reviewing" };
      expect(state.streamedFields).toEqual({});
      expect(state.streamedJson).toBe("");
      expect(state.currentPhase).toBe("Reviewing");
      yield { type: "error", error: "AI unavailable" };
      expect(state.stage).toBe("generating");
      yield { type: "draft", draft };
    });
    await state.generate(request, null, policy);
    expect(state.stage).toBe("review");
    expect(state.draft?.title).toBe("Harbour");
    expect(state.errorMsg).toBeNull();
    expect(deps.publishGeneratedCapture).toHaveBeenCalledOnce();
  });

  it("reaches review even when the journal is unavailable", async () => {
    const { state, deps } = setup();
    deps.publishGeneratedCapture.mockImplementation(() => {
      throw new Error("unavailable");
    });
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    await state.generate(request, null, policy);
    expect(state.stage).toBe("review");
    logger.mockRestore();
  });

  it("assigns one rumour batch ID and preserves it through cancel and restore", async () => {
    const rumourDraft = { ...draft, sourceGeneratorId: "rumour" as const };
    const { state } = setup([{ type: "draft", draft: rumourDraft }]);
    await state.generate({ ...request, generatorId: "rumour" }, null, policy);
    const batchId = state.draft?.rumourBatchId;
    expect(batchId).toBeTruthy();
    const keptDraft = state.draft!;
    state.cancel();
    state.restoreDraft(keptDraft);
    expect(state.draft?.rumourBatchId).toBe(batchId);
    const restoredDraft = state.draft!;
    state.cancel();
    state.restoreDraft(restoredDraft);
    expect(state.draft?.rumourBatchId).toBe(batchId);
  });

  it("surfaces a fatal request error and permits resetting the workflow", async () => {
    const { state, deps } = setup();
    deps.requestBuilder.build.mockRejectedValueOnce("offline");
    await state.generate(request, null, policy);
    expect(state.stage).toBe("error");
    expect(state.errorMsg).toBe("offline");
    state.reset();
    expect(state.stage).toBe("configure");
    expect(state.errorMsg).toBeNull();
    expect(state.draft).toBeNull();
  });

  it("blocks duplicate generation and ignores late events from a cancelled stream", async () => {
    const { state, deps } = setup();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.service.generateDraftStream.mockImplementation(async function* () {
      yield { type: "field", key: "title", value: "Preview" };
      await wait;
      yield { type: "draft", draft };
    });
    const running = state.generate(request, null, policy);
    await vi.waitFor(() => expect(state.streamedFields.title).toBe("Preview"));
    await state.generate(request, null, policy);
    expect(deps.requestBuilder.build).toHaveBeenCalledOnce();
    state.cancel();
    release();
    await running;
    expect(state.stage).toBe("configure");
    expect(state.streamedFields).toEqual({});
    expect(deps.publishGeneratedCapture).not.toHaveBeenCalled();
    state.stage = "saving";
    await state.generate(request, null, policy);
    expect(deps.requestBuilder.build).toHaveBeenCalledOnce();
  });

  it("ignores an abort rejection and keeps a newer run cancellable when the old run ends", async () => {
    const { state, deps } = setup();
    let rejectOld!: (reason: Error) => void;
    deps.requestBuilder.build.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOld = reject;
        }),
    );
    const old = state.generate(request, null, policy);
    state.cancel();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.service.generateDraftStream.mockImplementation(async function* () {
      await wait;
      yield { type: "draft", draft };
    });
    const current = state.generate(request, null, policy);
    rejectOld(new Error("aborted"));
    await old;
    expect(state.stage).toBe("generating");
    state.cancel();
    release();
    await current;
    expect(state.stage).toBe("configure");
    expect(state.draft).toBeNull();
    expect(state.lastRunContext).toBeNull();
  });

  it("treats an AbortError from requestBuilder.build as cancellation without starting the stream", async () => {
    const { state, deps } = setup();
    deps.requestBuilder.build.mockRejectedValueOnce(
      new DOMException(
        "Vault changed during generator preparation",
        "AbortError",
      ),
    );
    await state.generate(request, null, policy);
    expect(state.stage).toBe("configure");
    expect(state.errorMsg).toBeNull();
    expect(state.lastRunContext).toBeNull();
    expect(deps.service.generateDraftStream).not.toHaveBeenCalled();
  });

  it("retains lastRunContext for the active draft and clears it on configure or reset", async () => {
    const { state } = setup();
    await state.generate(
      {
        generatorId: "npc",
        options: { race: "Elf", role: "Merchant" },
        useAI: false,
      },
      null,
      policy,
      "fantasy",
    );
    expect(state.lastRunContext).toEqual({
      generatorId: "npc",
      themeId: "fantasy",
      options: { race: "Elf", role: "Merchant" },
    });

    state.configure();
    expect(state.lastRunContext).toBeNull();

    await state.generate(
      { generatorId: "creature", options: { category: "Beast" }, useAI: false },
      null,
      policy,
      "horror",
    );
    expect(state.lastRunContext).toEqual({
      generatorId: "creature",
      themeId: "horror",
      options: { category: "Beast" },
    });

    state.reset();
    expect(state.lastRunContext).toBeNull();
  });

  it("tracks staged progressSteps across phase events and clears them on completion, cancel, reset, and error", async () => {
    const steps: NonNullable<
      Extract<GenerationEvent, { type: "phase" }>["steps"]
    > = [
      { id: "core", label: "Premise, villain and stakes", status: "done" },
      {
        id: "scenes",
        label: "Writing the scenes",
        status: "active",
        detail: "2 of 4",
      },
    ];
    const { state, deps } = setup();
    deps.service.generateDraftStream.mockImplementation(async function* () {
      yield { type: "phase", label: "Writing the scenes (2 of 4)", steps };
      expect(state.progressSteps).toEqual(steps);
      yield { type: "draft", draft };
    });

    await state.generate(request, null, policy);
    expect(state.stage).toBe("review");
    expect(state.progressSteps).toBeNull();

    // Clears on cancel mid-stream
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.service.generateDraftStream.mockImplementation(async function* () {
      yield { type: "phase", label: "Writing the scenes (2 of 4)", steps };
      await wait;
      yield { type: "draft", draft };
    });
    const pending = state.generate(request, null, policy);
    await vi.waitFor(() => expect(state.progressSteps).toEqual(steps));
    state.cancel();
    expect(state.progressSteps).toBeNull();
    release();
    await pending;

    // Clears on error
    deps.service.generateDraftStream.mockImplementation(async function* () {
      yield { type: "phase", label: "Writing the scenes (2 of 4)", steps };
      throw new Error("stream boom");
    });
    await state.generate(request, null, policy);
    expect(state.stage).toBe("error");
    expect(state.progressSteps).toBeNull();
    state.reset();
    expect(state.progressSteps).toBeNull();
  });

  it("captures requestVaultId and discards Vault A's draft cleanly if the active vault switches mid-stream", async () => {
    let activeVaultId: string | null = "vault-a";
    let observedSignal: AbortSignal | undefined;
    const deps = {
      requestBuilder: {
        build: vi.fn(async () => request as GeneratorRunRequest),
      },
      service: {
        generateDraftStream: vi.fn(async function* (
          _req: GeneratorRunRequest,
          signal?: AbortSignal,
        ) {
          observedSignal = signal;
          yield {
            type: "phase" as const,
            label: "Premise, villain and stakes",
            steps: [
              {
                id: "core" as const,
                label: "Premise, villain and stakes",
                status: "active" as const,
              },
            ],
          };
          // User switches from Vault A to Vault B mid-generation
          activeVaultId = "vault-b";
          yield { type: "draft" as const, draft };
        }),
      },
      publishGeneratedCapture: vi.fn(),
      clock: { now: () => 123 },
      getActiveVaultId: () => activeVaultId,
    };
    const state = new CampaignGeneration(
      deps as unknown as ConstructorParameters<typeof CampaignGeneration>[0],
    );

    await state.generate(request, null, policy);

    expect(observedSignal?.aborted).toBe(true);
    expect(state.stage).toBe("configure");
    expect(state.draft).toBeNull();
    expect(state.progressSteps).toBeNull();
    expect(state.requestVaultId).toBeNull();
    expect(state.errorMsg).toBeNull();
    expect(deps.publishGeneratedCapture).not.toHaveBeenCalled();

    // When active vault stays unchanged, requestVaultId stays set for review/save
    await state.generate(request, null, policy);
    expect(state.stage).toBe("review");
    expect(state.requestVaultId).toBe("vault-b");
  });

  it("pins a fresh oneShotPackageId per one-shot draft, preserves it on restore, and clears it on configure/reset", async () => {
    let counter = 0;
    const oneShotDraft: GeneratedDraft = {
      ...draft,
      entityType: "note",
      sourceGeneratorId: "one-shot",
      oneShot: { title: "Lanterns" } as GeneratedDraft["oneShot"],
    };
    const deps = {
      requestBuilder: {
        build: vi.fn(async () => request as GeneratorRunRequest),
      },
      service: {
        generateDraftStream: vi.fn(async function* () {
          yield { type: "draft" as const, draft: oneShotDraft };
        }),
      },
      publishGeneratedCapture: vi.fn(),
      clock: { now: () => 123 },
      idGenerator: () => `uuid-${++counter}`,
    };
    const state = new CampaignGeneration(
      deps as unknown as ConstructorParameters<typeof CampaignGeneration>[0],
    );

    await state.generate(
      { generatorId: "one-shot", options: {}, useAI: false },
      null,
      policy,
    );
    expect(state.oneShotPackageId).toBe("one-shot-uuid-1");

    const kept = state.draft!;
    const pinnedId = state.oneShotPackageId!;
    state.configure();
    expect(state.oneShotPackageId).toBeNull();

    state.restoreDraft(kept, pinnedId);
    expect(state.oneShotPackageId).toBe("one-shot-uuid-1");

    state.reset();
    expect(state.oneShotPackageId).toBeNull();

    // Non-one-shot draft leaves oneShotPackageId null
    deps.service.generateDraftStream.mockImplementationOnce(async function* () {
      yield { type: "draft" as const, draft };
    });
    await state.generate(request, null, policy);
    expect(state.oneShotPackageId).toBeNull();
  });
});
