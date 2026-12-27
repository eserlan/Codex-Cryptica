import { describe, expect, it, vi } from "vitest";
import { createAudioEngineLoader } from "./audio-engine-loader";

describe("createAudioEngineLoader", () => {
  it("loads and initializes the audio engine once across concurrent callers (single-flight)", async () => {
    const soundBiteService = { loadFromEntity: vi.fn() } as any;
    let resolveLoad!: (value: { soundBiteService: any }) => void;
    const loadModules = vi.fn(
      () =>
        new Promise<{ soundBiteService: any }>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const { ensureAudioEngineInitialized } = createAudioEngineLoader({
      loadModules,
      notify: vi.fn(),
    });

    const first = ensureAudioEngineInitialized();
    const second = ensureAudioEngineInitialized();
    expect(first).toBe(second);

    await Promise.resolve();
    expect(loadModules).toHaveBeenCalledTimes(1);

    resolveLoad({ soundBiteService });
    await expect(Promise.all([first, second])).resolves.toEqual([
      { soundBiteService },
      { soundBiteService },
    ]);

    await expect(ensureAudioEngineInitialized()).resolves.toEqual({
      soundBiteService,
    });
    expect(loadModules).toHaveBeenCalledTimes(1);
  });

  it("clears the cached promise on rejection, notifies, and retries cleanly", async () => {
    const soundBiteService = { loadFromEntity: vi.fn() } as any;
    const notify = vi.fn();
    const loadModules = vi
      .fn()
      .mockRejectedValueOnce(new Error("audio chunk failed"))
      .mockResolvedValueOnce({ soundBiteService });

    const { ensureAudioEngineInitialized } = createAudioEngineLoader({
      loadModules,
      notify,
    });

    await expect(ensureAudioEngineInitialized()).rejects.toThrow(
      "audio chunk failed",
    );
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Could not load audio engine"),
      "error",
    );

    await expect(ensureAudioEngineInitialized()).resolves.toEqual({
      soundBiteService,
    });
    expect(loadModules).toHaveBeenCalledTimes(2);
  });

  it("clears the cached promise if loadModules throws synchronously or returns invalid service", async () => {
    const soundBiteService = { loadFromEntity: vi.fn() } as any;
    const notify = vi.fn();
    const loadModules = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("sync audio error");
      })
      .mockResolvedValueOnce({} as any)
      .mockResolvedValueOnce({ soundBiteService });

    const { ensureAudioEngineInitialized } = createAudioEngineLoader({
      loadModules,
      notify,
    });

    await expect(ensureAudioEngineInitialized()).rejects.toThrow(
      "sync audio error",
    );
    await expect(ensureAudioEngineInitialized()).rejects.toThrow(
      /failed to initialize/,
    );
    await expect(ensureAudioEngineInitialized()).resolves.toEqual({
      soundBiteService,
    });
    expect(notify).toHaveBeenCalledTimes(2);
  });
});
