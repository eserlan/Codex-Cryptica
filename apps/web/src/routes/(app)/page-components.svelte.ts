import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { isVersionSkewError } from "../../hooks.client";
const isSpecialEnv =
  import.meta.env.DEV || import.meta.env.VITE_STAGING === "true";
function classifyChunkFailure(error: unknown): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "offline";
  }
  if (isVersionSkewError(error)) {
    return "version_skew";
  }
  return "chunk_load_failed";
}

const logChunkError = (name: string, error: unknown) => {
  const reason = classifyChunkFailure(error);
  if (isSpecialEnv) {
    console.error(`Failed to load ${name} (${reason})`);
  } else {
    import("#lib/stores/debug.svelte.js")
      .then((m) => {
        if (m?.debugStore) {
          m.debugStore.error(`Failed to lazy-load component: ${name}`, {
            reason,
          });
        }
      })
      .catch(() => {
        console.error(`Failed to lazy-load component: ${name} (${reason})`);
      });
  }
};

export const defaultDependencies = {
  GraphView: () => import("../../lib/components/GraphView.svelte"),
  FrontPage: () => import("../../lib/components/world/FrontPage.svelte"),
  EntityDetailPanel: () =>
    import("../../lib/components/EntityDetailPanel.svelte"),
  EmbeddedEntityView: () =>
    import("../../lib/components/entity/EmbeddedEntityView.svelte"),
  GuestChatPanel: () =>
    import("../../lib/components/guest/GuestChatPanel.svelte"),
  logError: logChunkError,
};

const optionalComponents = [
  "FrontPage",
  "EntityDetailPanel",
  "EmbeddedEntityView",
  "GuestChatPanel",
] as const;
type OptionalComponent = (typeof optionalComponents)[number];

export class PageComponents {
  constructor(private readonly deps = defaultDependencies) {}
  graphChunkStatus = $state<"idle" | "loading" | "loaded" | "error">("idle");
  graphChunkReason = $state<string | undefined>(undefined);
  graphChunkInFlight: Promise<void> | null = null;

  loadGraphView() {
    if (this.GraphView || this.graphChunkInFlight) return;
    this.graphChunkStatus = "loading";
    this.graphChunkReason = undefined;
    this.graphChunkInFlight = this.deps
      .GraphView()
      .then((m) => {
        this.GraphView = m?.default ?? null;
        if (this.GraphView) {
          this.graphChunkStatus = "loaded";
        } else {
          this.graphChunkStatus = "error";
          this.graphChunkReason = "chunk_load_failed";
        }
      })
      .catch((err) => {
        this.graphChunkStatus = "error";
        this.graphChunkReason = classifyChunkFailure(err);
        this.deps.logError("GraphView", err);
      })
      .finally(() => {
        this.graphChunkInFlight = null;
      });
  }

  get needsLoading() {
    return (
      (!this.GraphView && this.graphChunkStatus === "idle") ||
      optionalComponents.some((name) => !this[name])
    );
  }

  loadHeavyComponents() {
    if (!this.GraphView && this.graphChunkStatus === "idle")
      this.loadGraphView();
    for (const name of optionalComponents) this.loadOptionalComponent(name);
  }

  private loadOptionalComponent(name: OptionalComponent) {
    if (this[name]) return;
    this.deps[name]()
      .then((module) => {
        this[name] = module?.default;
      })
      .catch((error) => {
        this.deps.logError(name, error);
        // Release GoalInvitation if FrontPage fails to load (#5623).
        if (name === "FrontPage") onboardingStore.dismissedWorldPage = true;
      });
  }

  // Dynamic imports for heavy components
  GraphView = $state<any>(null);
  FrontPage = $state<any>(null);
  EntityDetailPanel = $state<any>(null);
  EmbeddedEntityView = $state<any>(null);
  GuestChatPanel = $state<any>(null);
}
