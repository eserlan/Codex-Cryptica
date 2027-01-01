/**
 * Pure notice/discard-identity helpers and persistent focus restoration for
 * PendingImportFlow overlays whose opening notice button may unmount first.
 */

import type {
  DiscardPendingImportOptions,
  PendingImportResult,
} from "#lib/services/seo/import-types.js";

const PERSISTENT_FALLBACK_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function derivePendingImportNotice(state: {
  pendingImportDeferredToPicker: boolean;
  pendingAdventureDeferred: boolean;
  importFailed: boolean;
  importErrorMessage: string | null;
}): { message: string | null; actionLabel: string } | null {
  if (state.pendingImportDeferredToPicker) {
    return {
      message: "Choose a vault to finish adding it, or discard it.",
      actionLabel: "Choose vault",
    };
  }
  if (state.pendingAdventureDeferred) {
    return {
      message:
        "Your adventure draft is saved in this browser. Review and import it when you're ready, or discard it.",
      actionLabel: "Review & import",
    };
  }
  if (state.importFailed) {
    return { message: state.importErrorMessage, actionLabel: "Retry" };
  }
  return null;
}

export function nextDiscardIdentity(
  result: PendingImportResult,
  previous: DiscardPendingImportOptions | null,
): DiscardPendingImportOptions | null {
  if (result.status === "needs_adventure_confirmation") {
    return {
      fingerprint: result.fingerprint,
      choicesPackageId: result.envelope.packageId,
    };
  }
  if (result.status === "needs_vault_selection") {
    return result.fingerprint
      ? {
          fingerprint: result.fingerprint,
          ...(result.packageId ? { choicesPackageId: result.packageId } : {}),
        }
      : null;
  }
  if (result.status === "failed") {
    return result.fingerprint
      ? {
          fingerprint: result.fingerprint,
          ...(result.packageId ? { choicesPackageId: result.packageId } : {}),
        }
      : previous;
  }
  return null;
}

function isVisiblePersistentElement(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected || el === document.body) return false;
  if (el.closest("[inert]") || el.closest('[role="dialog"]')) return false;
  let current: HTMLElement | null = el;
  while (current) {
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") {
      return false;
    }
    current = current.parentElement;
  }
  return true;
}

/** Captures the currently focused element when it is outside transient import UI. */
export function captureReturnFocusTarget(
  transientNoticeRoot: Element | null,
): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  if (transientNoticeRoot?.contains(active)) return null;
  return isVisiblePersistentElement(active) ? active : null;
}

function findFallbackTarget(): HTMLElement | null {
  const routeContent = document.querySelector<HTMLElement>(
    '[data-testid="layout-route-content"]',
  );
  if (isVisiblePersistentElement(routeContent)) return routeContent;

  const main = document.querySelector<HTMLElement>("main");
  if (isVisiblePersistentElement(main)) {
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    return main;
  }

  for (const el of document.querySelectorAll<HTMLElement>(
    PERSISTENT_FALLBACK_SELECTOR,
  )) {
    if (isVisiblePersistentElement(el)) return el;
  }
  return null;
}

/**
 * Restores keyboard focus after a pending import modal or notice closes,
 * falling back to the route content landmark or first visible workspace control
 * when the original trigger unmounted.
 */
export function restorePersistentFocus(
  preferredTarget: HTMLElement | null,
): void {
  if (typeof document === "undefined") return;
  const active = document.activeElement;
  const needsRestore =
    !active ||
    active === document.body ||
    active === document.documentElement ||
    !active.isConnected ||
    Boolean(active.closest('[role="dialog"]'));
  if (!needsRestore) return;

  const target = isVisiblePersistentElement(preferredTarget)
    ? preferredTarget
    : findFallbackTarget();
  target?.focus({ preventScroll: true });
}

export function formatImportedNotice(
  count: number,
  rootTitle: string,
  vaultName: string,
): string {
  return count > 1
    ? `Added ${count} entries to ${vaultName}`
    : `Added "${rootTitle}" to ${vaultName}`;
}

export async function runDiscardPendingImport(deps: {
  identity: DiscardPendingImportOptions | null;
  discard: (
    expected?: DiscardPendingImportOptions,
  ) => { ok: true } | { ok: false; message: string; stale?: boolean };
  hasPendingKey: () => boolean;
  recheck: () => Promise<PendingImportResult | undefined>;
  clearUI: () => void;
  onResult: (result: PendingImportResult) => void;
  onStale: (message: string) => void;
  onFailure: (message: string) => void;
}): Promise<boolean> {
  const result = deps.discard(deps.identity ?? undefined);
  if (result && result.ok === false) {
    if (result.stale) {
      deps.clearUI();
      deps.onStale(result.message);
      if (deps.hasPendingKey()) {
        const next = await deps.recheck();
        if (next) deps.onResult(next);
      }
      return true;
    }
    deps.onFailure(result.message);
    return false;
  }
  deps.clearUI();
  return true;
}
