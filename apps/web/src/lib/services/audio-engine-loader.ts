import type { SoundBiteService } from "@codex/audio-engine";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

export interface LoadedAudioEngine {
  soundBiteService: SoundBiteService;
}

export interface AudioEngineLoaderDeps {
  loadModules?: () => Promise<LoadedAudioEngine>;
  notify?: (message: string, type: "success" | "info" | "error") => void;
}

const defaultLoadModules = async (): Promise<LoadedAudioEngine> => {
  const [
    audioEngine,
    { oracle },
    { oracleBridge },
    { vault },
    { debugStore },
    { createLazyAIClientManager },
    { writeOpfsFile, deleteOpfsEntry },
  ] = await Promise.all([
    import("@codex/audio-engine"),
    import("#lib/stores/oracle.svelte.js"),
    import("#lib/cloud-bridge/oracle-bridge.js"),
    import("#lib/stores/vault.svelte.js"),
    import("#lib/stores/debug.svelte.js"),
    import("#lib/services/lazy-ai-client-manager.js"),
    import("#lib/utils/opfs.js"),
  ]);

  audioEngine.initAudioEngine({
    vault,
    oracle,
    debugStore,
    oracleBridge,
    aiClientManager: createLazyAIClientManager(),
    writeOpfsFile,
    deleteOpfsEntry,
  });

  return { soundBiteService: audioEngine.soundBiteService };
};

/**
 * Creates a single-flight lazy initializer for `@codex/audio-engine`.
 * Clears the cached promise on rejection so subsequent calls retry cleanly.
 */
export function createAudioEngineLoader(deps: AudioEngineLoaderDeps = {}) {
  const loadModules = deps.loadModules ?? defaultLoadModules;
  const notify =
    deps.notify ?? ((message, type) => notificationStore.notify(message, type));

  let initialized: LoadedAudioEngine | null = null;
  let inFlight: Promise<LoadedAudioEngine> | null = null;

  const ensureAudioEngineInitialized = (): Promise<LoadedAudioEngine> => {
    if (initialized) return Promise.resolve(initialized);
    if (!inFlight) {
      const pending: Promise<LoadedAudioEngine> = Promise.resolve()
        .then(() => loadModules())
        .then((loaded) => {
          if (!loaded?.soundBiteService) {
            throw new Error("Audio engine failed to initialize");
          }
          initialized = loaded;
          return loaded;
        })
        .catch((error: unknown) => {
          if (inFlight === pending) {
            inFlight = null;
          }
          notify("Could not load audio engine. Please try again.", "error");
          throw error;
        });
      inFlight = pending;
    }
    return inFlight;
  };

  const reset = () => {
    initialized = null;
    inFlight = null;
  };

  return { ensureAudioEngineInitialized, reset };
}

const defaultAudioEngineLoader = createAudioEngineLoader();

export const ensureAudioEngineInitialized = () =>
  defaultAudioEngineLoader.ensureAudioEngineInitialized();
