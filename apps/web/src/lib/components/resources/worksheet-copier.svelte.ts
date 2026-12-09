import { onDestroy, tick } from "svelte";
import { copyTextToClipboard } from "#lib/utils/share-link.js";

export type WorksheetCopyState = "idle" | "copied" | "error";

export interface WorksheetCopier {
  copy: () => Promise<boolean>;
  clearFallback: () => void;
  readonly state: WorksheetCopyState;
  readonly manualFallbackText: string | null;
  readonly announcement: string;
  label: (idle: string, copied?: string, failed?: string) => string;
}

/**
 * Copy action for dynamic worksheet Markdown with accessible announcement,
 * stale-async guard, timer cleanup, and a manual-copy fallback when the
 * browser clipboard API is blocked.
 */
export function createDynamicCopier(
  getText: () => string,
  options: {
    clipboard?: Pick<Clipboard, "writeText">;
    documentRef?: Document;
    successMessage?: string;
    errorMessage?: string;
  } = {},
): WorksheetCopier {
  let state = $state<WorksheetCopyState>("idle");
  let manualFallbackText = $state<string | null>(null);
  let announcement = $state("");
  let generation = 0;
  let isDestroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clearPendingTimer() {
    if (!timer) return;
    clearTimeout(timer);
    timer = undefined;
  }

  function isStale(token: number): boolean {
    return isDestroyed || token !== generation;
  }

  function scheduleReset(token: number) {
    // ui-check-ignore: stored in `timer` and cleared in onDestroy
    timer = setTimeout(() => {
      if (isStale(token)) return;
      state = "idle";
      timer = undefined;
    }, 2400);
  }

  async function applyOutcome(
    ok: boolean,
    text: string,
    token: number,
  ): Promise<boolean> {
    if (!ok) {
      state = "error";
      manualFallbackText = text;
      announcement =
        options.errorMessage ??
        "Clipboard copy is unavailable. Copy the Markdown manually below.";
      scheduleReset(token);
      return false;
    }

    state = "copied";
    manualFallbackText = null;
    announcement = "";
    await tick();
    if (isStale(token)) return false;

    announcement =
      options.successMessage ?? "Copied worksheet Markdown to clipboard.";
    scheduleReset(token);
    return true;
  }

  onDestroy(() => {
    isDestroyed = true;
    clearPendingTimer();
  });

  async function copy(): Promise<boolean> {
    const token = ++generation;
    clearPendingTimer();

    const text = getText();
    const clipboard =
      options.clipboard ??
      (typeof navigator === "undefined" ? undefined : navigator.clipboard);
    const ok = await copyTextToClipboard(text, clipboard, options.documentRef);
    if (isStale(token)) return false;

    return applyOutcome(ok, text, token);
  }

  function clearFallback() {
    generation += 1;
    clearPendingTimer();
    manualFallbackText = null;
    if (state === "error") {
      state = "idle";
    }
    announcement = "";
  }

  return {
    copy,
    clearFallback,
    get state() {
      return state;
    },
    get manualFallbackText() {
      return manualFallbackText;
    },
    get announcement() {
      return announcement;
    },
    label(
      idle,
      copied = "Copied Markdown",
      failed = "Copy failed — use manual copy below",
    ) {
      if (state === "copied") return copied;
      if (state === "error") return failed;
      return idle;
    },
  };
}
