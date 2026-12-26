import type { AdventureJsonV1 } from "@codex/adventure-engine";
import type {
  AdventureExportCompileResult,
  TextDownloader,
} from "#lib/services/adventure/compiled-adventure-package.js";
import { basePath } from "#lib/utils/base-path.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";

export type CompiledAdventureOk = Extract<
  AdventureExportCompileResult,
  { ok: true }
>;

export type StagePendingAdventureFn = (
  pkg: AdventureJsonV1,
  sourceSlug: string,
  ownerToken?: string,
  options?: { gmRevealed?: boolean },
) =>
  | ({ ok: true } | { ok: false; error: string })
  | Promise<{ ok: true } | { ok: false; error: string }>;

export interface GuardedHandoffOrigin {
  run: number;
  ownerToken: string;
  handedOff: boolean;
}

export async function defaultExportAdventureFile(
  compiled: Pick<CompiledAdventureOk, "package">,
  downloader?: TextDownloader,
): Promise<{ filename: string }> {
  const { exportAdventurePackageFile } =
    await import("#lib/services/adventure/compiled-adventure-package.js");
  return exportAdventurePackageFile(compiled, downloader);
}

export async function defaultClearOwnedPending(
  ownerToken: string,
): Promise<void> {
  const { pendingAdventurePackageService } =
    await import("#lib/services/adventure/pending-adventure-package.js");
  pendingAdventurePackageService.clearIfOwned(ownerToken);
}

async function defaultStagePendingAdventure(
  pkg: AdventureJsonV1,
  sourceSlug: string,
  ownerToken: string,
  options?: { gmRevealed?: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { pendingAdventurePackageService } =
    await import("#lib/services/adventure/pending-adventure-package.js");
  return pendingAdventurePackageService.stage(
    pkg,
    sourceSlug,
    ownerToken,
    options,
  );
}

export async function defaultNavigateToSoloPending(): Promise<unknown> {
  const normalized = basePath().replace(/\/+$/, "");
  const url = `${normalized}/play/solo?launch=pending`;
  const [{ goto }, { dev }] = await Promise.all([
    import("$app/navigation"),
    import("$app/env"),
  ]);
  return dev ? window.location.assign(url) : goto(url);
}

function truncateLongShareId(sanitized: string): string {
  const hashSuffix = sanitized.match(/-[a-zA-Z0-9]+$/)?.[0] ?? "";
  if (hashSuffix.length > 0 && hashSuffix.length < 60) {
    const head = sanitized.slice(0, 64 - hashSuffix.length).replace(/-+$/g, "");
    const combined = `${head}${hashSuffix}`;
    if (combined.length >= 3 && combined.length <= 64) {
      return combined;
    }
  }
  const tail = sanitized.slice(-12);
  const head = sanitized.slice(0, 64 - tail.length - 1).replace(/-+$/g, "");
  return head ? `${head}-${tail}` : tail;
}

/** Normalizes any share slug to a schema-safe `AdventureJsonV1.id` (`3..64` chars). */
export function safeSharePackageId(rawShareId: string): string {
  const sanitized = rawShareId
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (sanitized.length >= 3 && sanitized.length <= 64) {
    return sanitized;
  }
  if (sanitized.length > 64) {
    return truncateLongShareId(sanitized);
  }
  return `share-${sanitized || "adventure"}`.slice(0, 64);
}

/** Ensures `labels[2]` carries `theme` when the share omitted explicit genre labels. */
export function buildEffectiveShareLabels(
  rawLabels: readonly string[] | undefined,
  rawTheme: string | undefined,
): string[] | undefined {
  if (rawLabels?.[2]?.trim()) return [...rawLabels];
  const trimmedTheme = rawTheme?.trim();
  if (!trimmedTheme) return rawLabels ? [...rawLabels] : undefined;
  return [
    rawLabels?.[0]?.trim() || "adventure",
    rawLabels?.[1]?.trim() || "shared-adventure",
    trimmedTheme,
    ...(rawLabels?.slice(3) ?? []),
  ];
}

async function bestEffortClearOwnedPending(
  clearFn: (ownerToken: string) => void | Promise<void>,
  ownerToken: string,
): Promise<void> {
  try {
    await clearFn(ownerToken);
  } catch {
    // Best-effort cleanup of superseded pending handoffs.
  }
}

/** Coordinates guarded compile/stage/navigate actions across reactive prop changes and unmount. */
export class GuardedHandoffLifecycle<
  TOrigin extends GuardedHandoffOrigin,
  TMode extends string = string,
> {
  busy = $state<TMode | null>(null);
  errorMessage = $state<string | null>(null);
  statusMessage = $state<string | null>(null);

  private actionRun = 0;
  private destroyed = false;
  private activePlayOrigin: TOrigin | null = null;

  constructor(
    private readonly onClearOwnedPending: (
      token: string,
    ) => void | Promise<void>,
  ) {}

  dropStaleOrigin(): void {
    if (!this.activePlayOrigin || this.activePlayOrigin.handedOff) return;
    const staleToken = this.activePlayOrigin.ownerToken;
    this.activePlayOrigin = null;
    void bestEffortClearOwnedPending(this.onClearOwnedPending, staleToken);
  }

  resetOnInputChange(): void {
    this.actionRun += 1;
    this.busy = null;
    this.errorMessage = null;
    this.statusMessage = null;
    this.dropStaleOrigin();
  }

  destroy(): void {
    this.destroyed = true;
    this.dropStaleOrigin();
  }

  isOriginStale(origin: TOrigin, inputsStillMatch: boolean): boolean {
    return this.destroyed || this.actionRun !== origin.run || !inputsStillMatch;
  }

  async runCompiled(params: {
    mode: TMode;
    fallbackError: string;
    createOrigin: (run: number, ownerToken: string) => TOrigin;
    isStale: (origin: TOrigin) => boolean;
    compile: (origin: TOrigin) => Promise<AdventureExportCompileResult>;
    execute: (compiled: CompiledAdventureOk, origin: TOrigin) => Promise<void>;
  }): Promise<void> {
    if (this.busy !== null) return;
    const origin = params.createOrigin(
      ++this.actionRun,
      systemIdGenerator.uuid(),
    );
    this.busy = params.mode;
    this.errorMessage = null;
    this.statusMessage = null;
    try {
      const compiled = await params.compile(origin);
      if (params.isStale(origin)) return;
      if (!compiled.ok) {
        this.errorMessage = compiled.error;
        return;
      }
      await params.execute(compiled, origin);
    } catch {
      if (!params.isStale(origin)) {
        this.errorMessage = params.fallbackError;
      }
    } finally {
      if (this.activePlayOrigin === origin) this.activePlayOrigin = null;
      if (this.actionRun === origin.run) this.busy = null;
    }
  }

  /** Resolves custom stage hook or defaults to `pendingAdventurePackageService.stage`. */
  stagePackage(params: {
    pkg: AdventureJsonV1;
    origin: TOrigin;
    sourceSlug: string;
    gmRevealed: boolean;
    isStale: (origin: TOrigin) => boolean;
    customStage?: StagePendingAdventureFn;
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    if (params.customStage) {
      return Promise.resolve(
        params.customStage(
          params.pkg,
          params.sourceSlug,
          params.origin.ownerToken,
          { gmRevealed: params.gmRevealed },
        ),
      );
    }
    if (params.isStale(params.origin)) {
      return Promise.resolve({ ok: false, error: "" });
    }
    return defaultStagePendingAdventure(
      params.pkg,
      params.sourceSlug,
      params.origin.ownerToken,
      { gmRevealed: params.gmRevealed },
    );
  }

  async stageAndNavigate(params: {
    origin: TOrigin;
    pkg: AdventureJsonV1;
    isStale: (origin: TOrigin) => boolean;
    stage: (
      pkg: AdventureJsonV1,
      origin: TOrigin,
    ) => Promise<{ ok: true } | { ok: false; error: string }>;
    beforeNavigate?: () => Promise<void>;
    navigate: () => unknown;
  }): Promise<void> {
    this.activePlayOrigin = params.origin;
    const staged = await params.stage(params.pkg, params.origin);
    if (params.isStale(params.origin)) {
      if (staged.ok) {
        await bestEffortClearOwnedPending(
          this.onClearOwnedPending,
          params.origin.ownerToken,
        );
      }
      return;
    }
    if (!staged.ok) {
      this.errorMessage = staged.error;
      return;
    }
    if (params.beforeNavigate) {
      await params.beforeNavigate();
      if (params.isStale(params.origin)) {
        await bestEffortClearOwnedPending(
          this.onClearOwnedPending,
          params.origin.ownerToken,
        );
        return;
      }
    }
    params.origin.handedOff = true;
    try {
      await params.navigate();
    } catch (cause) {
      params.origin.handedOff = false;
      await bestEffortClearOwnedPending(
        this.onClearOwnedPending,
        params.origin.ownerToken,
      );
      throw cause;
    }
  }
}
