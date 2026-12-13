import type { ComponentProps } from "svelte";
import {
  readyArtworkCatalogue,
  type ArtworkCatalogueReadiness,
} from "@codex/adventure-artwork-engine/demand";
import {
  contextualArtworkSummary,
  type ArtworkDisplayObservation,
} from "#lib/services/adventure/artwork/artwork-cue-assessment.js";
import type {
  ArtworkDisplayStatus,
  ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import type { AdventureSession } from "@codex/adventure-engine";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { createDisplayService } from "#lib/services/adventure/artwork/create-display-service.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import { summarizeArtworkCues } from "#lib/services/adventure/artwork/artwork-cue-summary.js";
import { artworkDemandReporter } from "#lib/services/adventure/artwork/artwork-demand-reporter.js";
import {
  selectPresentNpcPortrait,
  type ArtworkNpcEntity,
  type NpcPortraitSelection,
} from "#lib/services/adventure/artwork/npc-portrait-selection.js";
import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
import type { ArtworkBlobHandle } from "#lib/services/adventure/artwork/ports.js";
import { captureArtworkDiagnosticContext } from "#lib/services/adventure/artwork/artwork-diagnostic-context";
import type AdventureArtworkFeature from "./artwork/AdventureArtworkFeature.svelte";

const defaultDependencies = {
  preferences: artworkPreferences,
  suspend: () => artworkDemandReporter.suspend(),
  createDisplay: createDisplayService,
  getCatalogue: () => defaultArtworkCatalogue.get(),
  versionCatalogue: async (assets: readonly ArtworkAsset[]) =>
    (await defaultArtworkCatalogue.readiness()) ??
    (await readyArtworkCatalogue(assets)),
  isEnabled: () => featureFlags.isEnabled("adventureArtwork"),
  selectPortrait: selectPresentNpcPortrait,
  summarize: summarizeArtworkCues,
  resolveImage: (path: string) => vault.resolveImageUrl(path),
  report: (
    ...args: Parameters<typeof artworkDemandReporter.reportFromSummary>
  ) => artworkDemandReporter.reportFromSummary(...args),
};

interface ArtworkContext {
  session: AdventureSession | null;
  activeVaultId: string | null | undefined;
  entities: Readonly<Record<string, ArtworkNpcEntity>>;
  theme: string | undefined;
  readOnly?: boolean;
}

/** View-local catalogue subscriptions and the lifetime of the current NPC preview. */
export class AdventureFocusArtwork {
  private readonly dependencies: typeof defaultDependencies;
  private enabled = $state(true);
  private catalogue = $state<readonly ArtworkAsset[]>([]);
  private catalogueReadiness = $state.raw<ArtworkCatalogueReadiness>({
    status: "loading",
  });
  private display = $state<ArtworkDisplayService>();
  private locationObservation = $state.raw<
    (ArtworkDisplayObservation & { sessionId: string }) | null
  >(null);
  private portraitObservation = $state.raw<
    (ArtworkDisplayObservation & { sessionId: string }) | null
  >(null);
  portrait =
    $state<ComponentProps<typeof AdventureArtworkFeature>["portrait"]>(null);
  private selection = $derived.by(() =>
    this.flagEnabled
      ? this.dependencies.selectPortrait(...this.matchArguments)
      : null,
  );
  private baseCueSummary = $derived.by(() =>
    this.flagEnabled
      ? this.dependencies.summarize(...this.matchArguments)
      : null,
  );
  cueSummary = $derived.by(() =>
    this.baseCueSummary
      ? contextualArtworkSummary(
          this.baseCueSummary,
          this.catalogueReadiness.status,
          this.currentObservations,
        )
      : null,
  );

  constructor(
    private readonly getContext: () => ArtworkContext,
    dependencies: Partial<typeof defaultDependencies> = {},
  ) {
    this.dependencies = { ...defaultDependencies, ...dependencies };
    this.enabled = this.dependencies.preferences.enabled;
    $effect(() => {
      this.enabled = this.dependencies.preferences.enabled;
      return this.dependencies.preferences.subscribe((value) => {
        this.enabled = value;
      });
    });
    $effect(() => this.loadResources());
    $effect(() => this.reportDemand());
    $effect(() => {
      const onOnline = () => this.reportDemand();
      window.addEventListener("online", onOnline);
      return () => window.removeEventListener("online", onOnline);
    });
    $effect(() => this.loadPortrait());
  }

  get flagEnabled(): boolean {
    return this.dependencies.isEnabled();
  }

  private get matchArguments() {
    const { session, activeVaultId, entities, theme } = this.getContext();
    return [
      session,
      activeVaultId,
      entities,
      this.enabled,
      theme,
      this.catalogue,
    ] as const;
  }

  diagnosticContext(sessionId: string) {
    const { session, activeVaultId, entities, theme, readOnly } =
      this.getContext();
    if (
      !session ||
      session.id !== sessionId ||
      session.vaultId !== activeVaultId
    )
      return undefined;
    return captureArtworkDiagnosticContext(
      session,
      entities,
      theme,
      this.enabled && this.flagEnabled && !readOnly,
      this.catalogueReadiness,
    );
  }

  private get currentObservations(): ArtworkDisplayObservation[] {
    const sessionId = this.getContext().session?.id;
    return [this.locationObservation, this.portraitObservation].filter(
      (item): item is ArtworkDisplayObservation & { sessionId: string } =>
        !!item && item.sessionId === sessionId,
    );
  }

  recordLocationDisplay(
    sessionId: string,
    observation: ArtworkDisplayObservation,
  ): void {
    if (sessionId !== this.getContext().session?.id) return;
    this.locationObservation = { ...observation, sessionId };
  }

  private reportDemand(): void {
    const { readOnly, session } = this.getContext();
    if (
      readOnly ||
      !this.flagEnabled ||
      !this.enabled ||
      this.catalogueReadiness.status !== "ready"
    ) {
      this.dependencies.suspend();
      return;
    }
    this.dependencies.report(
      this.cueSummary,
      session?.id ?? null,
      this.catalogueReadiness,
    );
  }

  private loadResources(): (() => void) | undefined {
    if (!this.flagEnabled) {
      this.display = undefined;
      this.catalogue = [];
      this.catalogueReadiness = { status: "disabled" };
      return;
    }
    this.catalogueReadiness = { status: "loading" };
    let active = true;
    let resources: ReturnType<typeof createDisplayService> | undefined;
    try {
      resources = this.dependencies.createDisplay(
        this.dependencies.preferences,
      );
      this.display = resources.display;
    } catch {
      /* Private Vault images still work. */
    }
    void this.dependencies
      .getCatalogue()
      .then(async (assets) => {
        if (!active) return;
        if (assets === null) {
          this.catalogueReadiness = { status: "failed" };
          return;
        }
        this.catalogue = assets;
        const readiness = await this.dependencies.versionCatalogue(assets);
        if (active) this.catalogueReadiness = readiness;
      })
      .catch(() => {
        if (active) this.catalogueReadiness = { status: "failed" };
      });
    return () => {
      active = false;
      resources?.destroy();
    };
  }

  private loadPortrait(): (() => void) | undefined {
    const selection = this.selection;
    const display = this.display;
    this.portrait = null;
    this.portraitObservation = null;
    if (!selection) return;
    const controller = new AbortController();
    let owned: ArtworkBlobHandle | null = null;
    const sessionId = this.getContext().session?.id;
    const observe = (status: ArtworkDisplayStatus) => {
      if (!sessionId || controller.signal.aborted) return;
      this.portraitObservation = {
        sessionId,
        subjectKey: selection.subjectKey,
        match: selection.kind === "vault" ? "vault:custom" : selection.asset.id,
        status,
      };
    };
    if (selection.kind === "vault") {
      observe("pending");
      void this.loadPrivatePortrait(
        selection,
        controller.signal,
        observe,
      ).catch(() => observe("failed"));
    } else if (display) {
      observe("pending");
      void this.loadPublicPortrait(
        selection,
        display,
        controller.signal,
        (handle) => {
          owned = handle;
        },
        observe,
      ).catch(() => observe("failed"));
    }
    return () => {
      controller.abort();
      owned?.release();
    };
  }

  private async loadPrivatePortrait(
    selection: Extract<NpcPortraitSelection, { kind: "vault" }>,
    signal: AbortSignal,
    observe: (status: ArtworkDisplayStatus) => void,
  ): Promise<void> {
    const url = await this.dependencies.resolveImage(selection.image);
    if (signal.aborted) return;
    if (!url) {
      observe("failed");
      return;
    }
    this.portrait = {
      name: selection.name,
      ...(selection.subjectType === "monster"
        ? {
            subjectType: selection.subjectType,
            subjectKey: selection.subjectKey,
          }
        : {}),
      src: url,
      alt: selection.alt,
      description: selection.description,
      onDisplayStatus: observe,
    };
  }

  private async loadPublicPortrait(
    selection: Extract<NpcPortraitSelection, { kind: "catalogue" }>,
    display: ArtworkDisplayService,
    signal: AbortSignal,
    retain: (handle: ArtworkBlobHandle) => void,
    observe: (status: ArtworkDisplayStatus) => void,
  ): Promise<void> {
    const handle = await display.load(selection.asset, signal, "preview");
    if (signal.aborted) {
      handle?.release();
      return;
    }
    if (!handle) {
      observe("failed");
      return;
    }
    retain(handle);
    this.portrait = {
      name: selection.name,
      ...(selection.subjectType === "monster"
        ? {
            subjectType: selection.subjectType,
            subjectKey: selection.subjectKey,
          }
        : {}),
      src: handle.url,
      alt: selection.alt,
      aiLabel: selection.aiLabel,
      credits: selection.credits,
      description: selection.description,
      onDisplayStatus: observe,
      loadFull: (fullSignal) =>
        display.load(selection.asset, fullSignal, "display"),
    };
  }
}
