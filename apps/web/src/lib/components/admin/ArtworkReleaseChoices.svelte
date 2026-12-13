<script lang="ts">
  /** Promote to production and roll back: pick a target, then ask to confirm. */
  import type {
    VocabularyDraft,
    VocabularyEnvironment,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    environmentName,
    environmentState,
    releasesLiveIn,
    type ReleaseAction,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    draft,
    disabled,
    onrequest,
  }: {
    draft: VocabularyDraft;
    disabled: boolean;
    onrequest: (action: ReleaseAction) => void;
  } = $props();

  let promoteRelease = $state("");
  let rollbackChoice = $state<Record<VocabularyEnvironment, string>>({
    staging: "",
    prod: "",
  });

  const onStaging = $derived(releasesLiveIn(draft, "staging"));
  const promotable = $derived(
    onStaging.filter((r) => r !== environmentState(draft, "prod").release),
  );
  const targets = (environment: VocabularyEnvironment) =>
    releasesLiveIn(draft, environment).filter(
      (r) => r !== environmentState(draft, environment).release,
    );
  const buttonClass =
    "rounded border border-theme-text px-2 py-1 disabled:opacity-50";
  const selectClass =
    "rounded border border-theme-text bg-theme-bg px-1 py-1 text-theme-text";

  function rollback(environment: VocabularyEnvironment) {
    const choice = rollbackChoice[environment];
    onrequest({
      kind: "rollback",
      environment,
      release: choice === "bundled" ? "bundled" : Number(choice),
    });
  }
</script>

<section class="flex flex-col gap-2 border-t border-theme-border pt-3">
  <h3 class="font-semibold">Promote to production</h3>
  {#if onStaging.length === 0}
    <p>
      Production only takes a release that has been live on staging first.
      Publish to staging to start.
    </p>
  {:else}
    <label class="flex items-center gap-1"
      >Release
      <select bind:value={promoteRelease} class={selectClass}>
        <option value="">Choose a release…</option>
        {#each promotable as release (release)}
          <option value={String(release)}>Release {release}</option>
        {/each}
      </select>
    </label>
  {/if}
  <button
    type="button"
    class="w-fit {buttonClass}"
    disabled={disabled || promoteRelease === ""}
    onclick={() =>
      onrequest({ kind: "promote", release: Number(promoteRelease) })}
    >Promote to production</button
  >
</section>

<section class="flex flex-col gap-2 border-t border-theme-border pt-3">
  <h3 class="font-semibold">Roll back</h3>
  {#each ["staging", "prod"] as const as environment (environment)}
    <div class="flex items-center gap-2">
      <label class="flex items-center gap-1"
        >Roll back {environmentName(environment)} to
        <select bind:value={rollbackChoice[environment]} class={selectClass}>
          <option value="">Choose…</option>
          {#each targets(environment) as release (release)}
            <option value={String(release)}>Release {release}</option>
          {/each}
          <option value="bundled">Built-in vocabulary</option>
        </select>
      </label>
      <button
        type="button"
        class={buttonClass}
        disabled={disabled || !rollbackChoice[environment]}
        onclick={() => rollback(environment)}
        >Roll back {environmentName(environment)}</button
      >
    </div>
  {/each}
</section>
