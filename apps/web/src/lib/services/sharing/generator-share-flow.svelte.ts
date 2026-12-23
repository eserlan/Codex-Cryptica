/**
 * Share flow state machine similar to MonsterLabs handoff.
 * Handles confirm → loading → ready states for safe async share creation.
 */
import type { ShareModerationStatus } from "schema";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

export type GeneratorShareFlowState = "confirm" | "loading" | "ready";

export interface ShareFlowOptions {
  isPublic?: boolean;
}

export interface PreparedShareData {
  url: string;
  title?: string;
  text?: string;
  isPublic?: boolean;
  moderationStatus?: ShareModerationStatus;
  generatorId?: string;
}

export function isPublicApprovedShare(
  data?: Pick<PreparedShareData, "isPublic" | "moderationStatus">,
): boolean {
  return (
    data?.isPublic === true &&
    (data.moderationStatus === undefined ||
      data.moderationStatus === "approved")
  );
}

export interface ShareFlowInput {
  title: string;
  prepareShare: (options?: ShareFlowOptions) => Promise<PreparedShareData>;
}

export function createGeneratorShareFlow() {
  let state = $state<GeneratorShareFlowState>("confirm");
  let open = $state(false);
  let subject = $state<string | undefined>(undefined);
  let shareData = $state<PreparedShareData | undefined>(undefined);
  let pendingInput: ShareFlowInput | null = null;

  function start(input: ShareFlowInput) {
    pendingInput = input;
    subject = input.title;
    shareData = undefined;
    state = "confirm";
    open = true;
  }

  function close() {
    open = false;
    pendingInput = null;
    shareData = undefined;
  }

  async function confirm(options?: ShareFlowOptions) {
    if (!pendingInput || state !== "confirm") return;
    state = "loading";
    try {
      const data = await pendingInput.prepareShare(options);
      shareData = data;
      state = "ready";
      // Try to call navigator.share if available, but don't fail if it doesn't work
      if (typeof navigator !== "undefined" && navigator.share) {
        try {
          await navigator.share({
            title: data.title,
            text: data.text,
            url: data.url,
          });
          if (!isPublicApprovedShare(data)) {
            close();
          }
          return;
        } catch (err) {
          // User cancelled or navigator.share failed, but the ready state
          // modal with copy/link buttons is still available as fallback
          if ((err as { name?: string })?.name !== "AbortError") {
            console.warn("[ShareFlow] navigator.share failed", err);
          }
        }
      }
    } catch (_err) {
      notificationStore.notify("Could not create a share link.", "error");
      close();
    }
  }

  function copyLink(link: string) {
    void navigator.clipboard
      .writeText(link)
      .then(() => {
        notificationStore.notify("Link copied to clipboard", "success");
      })
      .catch(() => {
        notificationStore.notify("Failed to copy link", "error");
      });
  }

  return {
    get state() {
      return state;
    },
    get open() {
      return open;
    },
    get subject() {
      return subject;
    },
    get shareData() {
      return shareData;
    },
    start,
    confirm,
    close,
    copyLink,
  };
}

export type GeneratorShareFlow = ReturnType<typeof createGeneratorShareFlow>;
