<script lang="ts">
  /**
   * The panels behind one word's actions: synonyms, rename and retire. The
   * Worker refuses what it refuses; the reasons shown here come from it too.
   */
  import { RULE_REQUIRED_WORDS } from "@codex/adventure-artwork-engine/vocabulary";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
    VocabularyEntryView,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    parseSynonyms,
    failureOf,
    wordEditIssues,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    draft,
    entry,
    kind,
    reviewer,
    onchanged,
    onclose,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    entry: VocabularyEntryView;
    kind: "synonyms" | "rename" | "retire";
    reviewer: string;
    onchanged: () => void | Promise<void>;
    onclose: () => void;
  } = $props();

  const revision = $derived(
    draft.words.find((row) => row.word === entry.word)?.revision,
  );
  let synonymText = $state(entry.synonyms.join(", "));
  let newName = $state("");
  let keepOld = $state(true);
  let confirmCount = $state<number | null>(null);
  let saving = $state(false);
  let error = $state("");
  let issues = $state<string[]>([]);

  const synonyms = $derived(parseSynonyms(synonymText));
  const liveIssues = $derived(
    kind === "synonyms"
      ? wordEditIssues(draft, {
          word: entry.word,
          facets: entry.facets,
          synonyms,
        }).map((i) => i.message)
      : kind === "rename" && newName
        ? wordEditIssues(draft, {
            word: newName,
            facets: entry.facets,
            synonyms: [],
          }).map((i) => i.message)
        : [],
  );
  const isRuleWord = $derived(entry.word in RULE_REQUIRED_WORDS);
  const ancestryInUse = $derived(
    entry.facets.includes("ancestry") && entry.usage > 0,
  );
  const count = $derived(confirmCount ?? entry.usage);
  const blockedReason = $derived(
    isRuleWord
      ? `"${entry.word}" is used by the matching rules, so it cannot be ${kind === "rename" ? "renamed" : "retired"}.`
      : kind === "retire" && ancestryInUse
        ? `"${entry.word}" is an ancestry on ${entry.usage} assets. Retag them first, or they would count as human.`
        : "",
  );

  async function run(action: () => Promise<unknown>) {
    saving = true;
    error = "";
    issues = [];
    try {
      await action();
      await onchanged();
      onclose();
    } catch (cause) {
      ({ message: error, issues } = failureOf(
        cause,
        "Could not save the change.",
      ));
      // The count moved since the list was loaded: ask again with the new one.
      if (
        cause instanceof AdminConsoleError &&
        cause.details?.code === "retired-in-use" &&
        cause.details.count !== undefined
      )
        confirmCount = cause.details.count;
    } finally {
      saving = false;
    }
  }

  const who = $derived({ reviewer, expectedRevision: revision });
  const primary = $derived.by(() => {
    if (kind === "synonyms")
      return {
        label: "Save synonyms",
        disabled: liveIssues.length > 0,
        run: () =>
          run(() => service.saveWord(token, entry.word, { synonyms, ...who })),
      };
    if (kind === "rename")
      return {
        label: "Rename",
        disabled:
          !newName.trim() || liveIssues.length > 0 || blockedReason !== "",
        run: () =>
          run(() =>
            service.renameWord(token, entry.word, {
              to: newName.trim(),
              keepAsSynonym: keepOld,
              ...who,
            }),
          ),
      };
    return {
      label: count > 0 ? `Retire and remove from ${count} assets` : "Retire",
      disabled: blockedReason !== "",
      run: () =>
        run(() =>
          service.retireWord(token, entry.word, {
            confirmRemoveFrom: count,
            ...who,
          }),
        ),
    };
  });
  const inputClass =
    "rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text";
  const buttonClass =
    "rounded border border-theme-text px-2 py-1 disabled:opacity-50";
</script>

<tr class="border-b border-theme-border" data-testid="word-actions">
  <td colspan="7" class="flex flex-col gap-2 bg-theme-surface p-2">
    {#if kind === "synonyms"}
      <label class="flex flex-col gap-1">
        Synonyms for {entry.word} (separate with commas)
        <input bind:value={synonymText} class={inputClass} />
      </label>
    {:else if kind === "rename"}
      <label class="flex flex-col gap-1">
        New word for {entry.word}
        <input bind:value={newName} class={inputClass} />
      </label>
      <label class="flex items-center gap-1">
        <input type="checkbox" bind:checked={keepOld} />
        Keep the old word as a synonym
      </label>
    {:else}
      <p>
        {#if count > 0}
          "{entry.word}" is on {count} assets. Retiring it removes it from them.
        {:else}
          "{entry.word}" is not on any asset.
        {/if}
      </p>
    {/if}

    {#each blockedReason ? [blockedReason] : liveIssues as message (message)}
      <p role="alert" class="text-theme-text">{message}</p>
    {/each}
    {#if error}
      <p role="alert" class="text-theme-text">{error}</p>
      {#each issues as message (message)}
        <p class="text-theme-text">{message}</p>
      {/each}
    {/if}

    <div class="flex gap-2">
      <button
        type="button"
        class={buttonClass}
        disabled={saving || primary.disabled}
        onclick={primary.run}>{primary.label}</button
      >
      <button type="button" class={buttonClass} onclick={onclose}>Cancel</button
      >
    </div>
  </td>
</tr>
