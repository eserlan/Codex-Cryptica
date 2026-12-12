<script lang="ts">
  /**
   * Publish, promote and roll back (#5884). Each action names the environment
   * and release in a confirmation first. The Worker enforces the staging-first
   * rule; this view only keeps the buttons honest.
   */
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
    VocabularyEnvironment,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    confirmationText,
    environmentState,
    failureOf,
    nextReleaseNumber,
    resultNotice,
    type ReleaseAction,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import ArtworkReleaseChoices from "./ArtworkReleaseChoices.svelte";

  let {
    service,
    token,
    draft,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  let pending = $state<ReleaseAction | null>(null);
  let working = $state(false);
  let error = $state("");
  let issues = $state<string[]>([]);
  let notice = $state("");

  const nextRelease = $derived(nextReleaseNumber(draft));
  const errorsInDraft = $derived(
    draft.issues.filter((i) => i.severity !== "warning"),
  );
  const canPublish = $derived(draft.valid && errorsInDraft.length === 0);

  const targetOf = (action: ReleaseAction): VocabularyEnvironment =>
    action.kind === "publish"
      ? "staging"
      : action.kind === "promote"
        ? "prod"
        : action.environment;

  function send(action: ReleaseAction) {
    const environment = targetOf(action);
    const expectedPointer = environmentState(draft, environment).fingerprint;
    if (action.kind === "rollback")
      return service.rollback(token, {
        environment,
        release: action.release,
        expectedPointer,
        reviewer,
      });
    return service.publish(token, {
      environment,
      source: action.kind === "publish" ? "draft" : action.release,
      expectedPointer,
      ...(action.kind === "publish"
        ? { expectedDraftRevision: draft.draftRevision }
        : {}),
      reviewer,
    });
  }

  async function confirm() {
    if (!pending) return;
    const action = pending;
    working = true;
    error = "";
    issues = [];
    notice = "";
    try {
      notice = resultNotice(action, await send(action));
      pending = null;
      await onchanged();
    } catch (cause) {
      ({ message: error, issues } = failureOf(
        cause,
        "Could not complete the action.",
      ));
      pending = null;
    } finally {
      working = false;
    }
  }

  const buttonClass =
    "rounded border border-theme-text px-2 py-1 disabled:opacity-50";
</script>

<div class="flex flex-col gap-3 text-xs" data-testid="release-actions">
  <section class="flex flex-col gap-2">
    <h3 class="font-semibold">Publish to staging</h3>
    {#if !canPublish}
      <p role="alert">Fix these before publishing:</p>
      <ul>
        {#each errorsInDraft as issue (issue.code + issue.target + issue.message)}
          <li>{issue.message}</li>
        {/each}
      </ul>
    {/if}
    <button
      type="button"
      class="w-fit {buttonClass}"
      disabled={working || !canPublish || !reviewer}
      onclick={() => (pending = { kind: "publish" })}
      >Publish release {nextRelease} to staging</button
    >
  </section>

  <ArtworkReleaseChoices
    {draft}
    disabled={working || !reviewer}
    onrequest={(action) => (pending = action)}
  />

  {#if pending}
    <div
      role="alertdialog"
      aria-label="Confirm"
      class="flex flex-col gap-2 rounded border border-theme-text bg-theme-surface p-2"
    >
      <p>{confirmationText(pending, nextRelease)}</p>
      <div class="flex gap-2">
        <button
          type="button"
          class={buttonClass}
          disabled={working}
          onclick={confirm}>Confirm</button
        >
        <button
          type="button"
          class={buttonClass}
          disabled={working}
          onclick={() => (pending = null)}>Cancel</button
        >
      </div>
    </div>
  {/if}
  {#if error}
    <p role="alert">{error}</p>
    {#each issues as message (message)}
      <p>{message}</p>
    {/each}
  {/if}
  {#if notice}<p role="status">{notice}</p>{/if}
</div>
