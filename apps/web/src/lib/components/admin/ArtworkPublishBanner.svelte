<script lang="ts">
  /**
   * Compact top status banner for publishing unpublished vocabulary/catalogue
   * draft changes to staging and production in one click from any curation tab.
   */
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
    VocabularyIssueView,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    environmentState,
    failureOf,
    hasUnpublishedDraftChanges,
    isReviewerName,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    draft,
    reviewer,
    onpublished,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft | null;
    reviewer: string;
    onpublished: () => void | Promise<void>;
  } = $props();

  type PublishStep = "idle" | "staging" | "prod";

  let step = $state<PublishStep>("idle");
  let errorState = $state<{
    draft: VocabularyDraft;
    message: string;
    issues: string[];
  } | null>(null);
  let stagedForDraft = $state<{
    draft: VocabularyDraft;
    fingerprint: string | null;
  } | null>(null);

  const BUTTON_LABELS: Readonly<Record<PublishStep, string>> = {
    idle: "Publish to Prod",
    staging: "Publishing to staging…",
    prod: "Publishing to production…",
  };

  function buildStatusDetails(
    currentDraft: VocabularyDraft,
    isReviewerValid: boolean,
    isDraftValid: boolean,
    errors: readonly VocabularyIssueView[],
  ): string {
    const parts: string[] = [];
    const prod = environmentState(currentDraft, "prod");
    parts.push(
      prod.release !== null
        ? `Production is on release ${prod.release}.`
        : "No production release published yet.",
    );
    const staging = environmentState(currentDraft, "staging");
    if (
      staging.fingerprint === currentDraft.fingerprint &&
      staging.release !== null
    ) {
      parts.push(`Staging is on release ${staging.release}.`);
    }
    if (!isReviewerValid) {
      parts.push("Enter your reviewer name to publish.");
    } else if (!isDraftValid) {
      const reason = errors[0]?.message ?? "draft is invalid.";
      parts.push(`Fix draft validation errors before publishing: ${reason}`);
    }
    return parts.join(" ");
  }

  const hasChanges = $derived(hasUnpublishedDraftChanges(draft));
  const errorsInDraft = $derived(
    (draft?.issues ?? []).filter((issue) => issue.severity !== "warning"),
  );
  const canPublishDraft = $derived(
    Boolean(draft?.valid) && errorsInDraft.length === 0,
  );
  const reviewerValid = $derived(isReviewerName(reviewer));
  const publishing = $derived(step !== "idle");
  const activeError = $derived(
    errorState && errorState.draft === draft ? errorState : null,
  );
  const buttonDisabled = $derived(
    publishing || !draft || !canPublishDraft || !reviewerValid,
  );
  const buttonLabel = $derived(BUTTON_LABELS[step]);
  const iconClass = $derived(
    publishing
      ? "icon-[lucide--loader-2] animate-spin"
      : "icon-[lucide--upload]",
  );
  const statusDetails = $derived(
    draft
      ? buildStatusDetails(draft, reviewerValid, canPublishDraft, errorsInDraft)
      : "",
  );

  function resolveStagingPointer(currentDraft: VocabularyDraft): string | null {
    return stagedForDraft?.draft === currentDraft
      ? stagedForDraft.fingerprint
      : environmentState(currentDraft, "staging").fingerprint;
  }

  async function publishDraftToStaging(
    currentDraft: VocabularyDraft,
    trimmedReviewer: string,
  ): Promise<number> {
    const staged = await service.publish(token, {
      environment: "staging",
      source: "draft",
      expectedPointer: resolveStagingPointer(currentDraft),
      expectedDraftRevision: currentDraft.draftRevision,
      reviewer: trimmedReviewer,
    });
    if (staged.release === null) {
      throw new AdminConsoleError(
        "Staging publish did not return a release number.",
      );
    }
    stagedForDraft = {
      draft: currentDraft,
      fingerprint: staged.fingerprint,
    };
    return staged.release;
  }

  async function publishToProd() {
    if (!draft || buttonDisabled) return;
    const currentDraft = draft;
    const trimmedReviewer = reviewer.trim();
    const prodPointer = environmentState(currentDraft, "prod").fingerprint;
    errorState = null;

    try {
      step = "staging";
      const release = await publishDraftToStaging(
        currentDraft,
        trimmedReviewer,
      );
      step = "prod";
      await service.publish(token, {
        environment: "prod",
        source: release,
        expectedPointer: prodPointer,
        reviewer: trimmedReviewer,
      });
      stagedForDraft = null;
      await onpublished();
    } catch (cause) {
      const fallback =
        step === "staging"
          ? "Could not publish to staging."
          : "Could not publish to production.";
      const { message, issues } = failureOf(cause, fallback);
      errorState = { draft: currentDraft, message, issues };
    } finally {
      step = "idle";
    }
  }
</script>

{#if draft && hasChanges}
  <div
    class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-theme-border-interactive bg-theme-surface px-3 py-2 text-xs text-theme-text"
    data-testid="artwork-publish-banner"
  >
    <div class="flex flex-col gap-0.5">
      <p class="font-semibold">
        Unpublished draft changes (revision {draft.draftRevision})
      </p>
      <p class="text-theme-text">{statusDetails}</p>
      {#if activeError}
        <p class="text-theme-text" role="alert">{activeError.message}</p>
        {#each activeError.issues as message (message)}
          <p class="text-theme-text">{message}</p>
        {/each}
      {/if}
    </div>
    <button
      type="button"
      disabled={buttonDisabled}
      class="inline-flex items-center gap-1.5 rounded border border-theme-text bg-theme-primary px-2.5 py-1 font-medium text-theme-on-primary disabled:cursor-not-allowed disabled:border-dashed"
      onclick={() => void publishToProd()}
    >
      <span class="{iconClass} h-3.5 w-3.5" aria-hidden="true"></span>
      {buttonLabel}
    </button>
  </div>
{/if}
