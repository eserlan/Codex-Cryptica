import { browser } from "$app/env";
import { match, resolve } from "$app/paths";
import { basePath } from "#lib/utils/base-path.js";
import { page } from "$app/state";
import { onMount, onDestroy } from "svelte";
import { ensureRandomSourcesLoaded } from "#lib/features/random/index.js";
import { preloadCode } from "$app/navigation";
import { helpStore } from "#lib/stores/help.svelte.js";
import { searchStore } from "#lib/stores/search.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { categories } from "#lib/stores/categories.svelte.js";
import { appEventBus, CrossTabBroadcaster } from "@codex/events";
import { configureGDriveSyncLoader } from "#lib/services/gdrive-sync-loader.js";
import { createLazyAIClientManager } from "#lib/services/lazy-ai-client-manager.js";
import { getDB, DB_NAME, DB_VERSION } from "#lib/utils/idb.js";
import { isEntityVisible } from "schema";
import {
  bootSystem,
  initializeGlobalListeners,
  setupWindowGlobals,
  registerServiceWorker,
  type VaultServiceWorkerSession,
} from "#lib/app/init/app-init.js";
import { isVaultAppPath } from "#lib/service-worker/lifecycle.js";
import { initOnboardingFunnel } from "#lib/app/onboarding/onboarding-funnel-init.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { connectionModeStore } from "#lib/stores/ui/connection-mode.svelte.js";
import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";
import { worldStore } from "#lib/stores/world.svelte.js";
import { initAudioEngine } from "@codex/audio-engine";
import { debugStore } from "#lib/stores/debug.svelte.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { oracleBridge } from "#lib/cloud-bridge/oracle-bridge.js";
import { writeOpfsFile, deleteOpfsEntry } from "#lib/utils/opfs.js";

export function initializeLayoutBootstrap(
  isPopup: () => boolean,
  setDocumentVisible: (visible: boolean) => void,
) {
  let hasBooted = $state(false);
  let globalListenersCleanup: (() => void) | null = null;
  let crossTabBroadcaster: InstanceType<typeof CrossTabBroadcaster> | null =
    null;
  let serviceWorkerSession = $state<VaultServiceWorkerSession | undefined>(
    undefined,
  );
  const isVaultCacheSessionActive = () => {
    const base = basePath();
    const pathname =
      base && page.url.pathname.startsWith(base)
        ? page.url.pathname.slice(base.length) || "/"
        : page.url.pathname;

    return (
      !!vault.activeVaultId &&
      !sessionModeStore.isGuestMode &&
      !sessionModeStore.isDemoMode &&
      isVaultAppPath(pathname)
    );
  };

  // Set up global listeners BEFORE bootSystem to avoid missing vault-switched events
  $effect(() => {
    if (browser && !globalListenersCleanup) {
      globalListenersCleanup = initializeGlobalListeners();
    }
  });

  // The Shelf is shared by every vault in this browser, so it starts listening
  // once here rather than per-vault. Any import that never finished — a crashed
  // tab, a browser closed mid-write — is rolled back before the Shelf becomes
  // usable, so a half-written import cannot be mistaken for real content
  // (156-entity-shelf, FR-020).
  onMount(() => {
    if (!browser) return;
    let disposed = false;
    let stopShelf: (() => void) | null = null;
    void import("#lib/features/shelf/index.js")
      .then(({ shelf }) => {
        if (disposed) return;
        shelf.start();
        stopShelf = () => shelf.stop();
        void shelf.recoverCrashedImports().then(() => shelf.refresh());
      })
      .catch((error) => {
        console.warn("[Shelf] Failed to load shelf store", error);
      });
    return () => {
      disposed = true;
      stopShelf?.();
    };
  });

  // Tables and decks are needed wherever /table and /deck can be typed, which
  // is anywhere the Oracle is — not only on their own routes (#2247, FR-039).
  $effect(() => {
    void vault.activeVaultId;
    void ensureRandomSourcesLoaded();
  });

  // Map and canvas only matter once a real Vault session is active. Keeping
  // these route chunks out of the landing shell avoids loading their editor
  // runtimes during a cold visit to `/`.
  const resolveWorkspacePath = resolve as unknown as (path: string) => string;
  $effect(() => {
    if (!vault.activeVaultId) return;
    void Promise.all(
      ["/canvas", "/map"].map((path) => match(resolveWorkspacePath(path))),
    )
      .then((routes) => Promise.all(routes.map(preloadWorkspace)))
      .catch(() => {});
  });

  function preloadWorkspace(route: Awaited<ReturnType<typeof match>>) {
    return route ? preloadCode(route.id) : Promise.resolve();
  }

  // Initialization Logic
  $effect(() => {
    // This layout only serves workspace routes — always boot except on landing page
    const isLandingPage = page.url.pathname === "/" || page.url.pathname === "";
    const shouldShowLanding = onboardingStore.isLandingPageVisible;

    if (!hasBooted) {
      if (!isLandingPage || !shouldShowLanding || isPopup()) {
        hasBooted = bootSystem({
          categories,
          vault,
          sessionModeStore,
        });
      }
    }
  });

  onMount(() => {
    if (browser) {
      void import("#lib/services/ai/session-bootstrap.js").then((m) =>
        m.initAiSession(),
      );
      void import("#lib/services/mobile/capacitor-bridge.js").then((m) =>
        m.capacitorBridge.init(),
      );
    }

    initAudioEngine({
      vault,
      oracle,
      debugStore,
      oracleBridge,
      aiClientManager: createLazyAIClientManager(),
      writeOpfsFile,
      deleteOpfsEntry,
    });

    (async () => {
      setDocumentVisible(!document.hidden);
      initOnboardingFunnel();
      helpStore.init();
      await themeStore.init();
      configureGDriveSyncLoader(() => ({
        getDB,
        dbName: DB_NAME,
        dbVersion: DB_VERSION,
        appEventBus,
        vault: {
          get activeVaultId() {
            return vault.activeVaultId;
          },
          get activeVaultRecord() {
            return vault.activeVaultRecord ?? null;
          },
          createVault: (name) => vault.createVault(name),
          switchVault: (id) => vault.switchVault(id),
          getActiveVaultHandle: async () =>
            (await vault.getActiveVaultHandle()) ?? null,
          getSpecificVaultHandle: async (id) =>
            (await vault.getSpecificVaultHandle(id)) ?? null,
        },
        listVaults: () => vaultRegistry.listVaults(),
      }));

      serviceWorkerSession = registerServiceWorker();
      serviceWorkerSession.setVaultSessionActive(isVaultCacheSessionActive());

      if (browser) {
        crossTabBroadcaster = new CrossTabBroadcaster(appEventBus);
      }

      console.log("[Layout] Calling setupWindowGlobals");
      const featureGlobals = await loadFeatureWindowGlobals();

      setupWindowGlobals({
        searchStore,
        vault,
        vaultRegistry,
        helpStore,
        categories,
        onboardingStore,
        sessionModeStore,
        notificationStore,
        layoutUIStore,
        modalUIStore,
        discoveryPolicyStore,
        connectionModeStore,
        explorerUIStore,
        isEntityVisible,
        eventBus: appEventBus,
        ...featureGlobals,
      });

      if (import.meta.env.DEV || import.meta.env.VITE_STAGING === "true") {
        (window as any).worldStore = worldStore;
        void featureGlobals.oracle?.init();
      }
    })();
  });

  async function loadFeatureWindowGlobals() {
    const isSpecialEnv =
      import.meta.env.DEV || import.meta.env.VITE_STAGING === "true";

    if (!isSpecialEnv) return {};

    const [{ canvasRegistry }, { graph }, { oracle }, { calendarStore }] =
      await Promise.all([
        import("#lib/stores/canvas-registry.svelte.js"),
        import("#lib/stores/graph.svelte.js"),
        import("#lib/stores/oracle.svelte.js"),
        import("#lib/stores/calendar.svelte.js"),
      ]);

    return { canvasRegistry, graph, oracle, calendarStore };
  }

  $effect(() => {
    serviceWorkerSession?.setVaultSessionActive(isVaultCacheSessionActive());
  });
  onDestroy(() => {
    serviceWorkerSession?.destroy();
    serviceWorkerSession = undefined;
    crossTabBroadcaster?.destroy();
    crossTabBroadcaster = null;
  });
}
