<script lang="ts">
  import {
    startSceneCandidates,
    type AdventureJsonV1,
    type StoredAdventurePackage,
  } from "@codex/adventure-engine";
  import AdventureCreatureImportDialog from "./AdventureCreatureImportDialog.svelte";
  import AdventurePackageCard from "./AdventurePackageCard.svelte";
  import ApprovedAdventureStartPicker from "./ApprovedAdventureStartPicker.svelte";
  import type { AdventurePackageLibrary } from "./adventure-package-library.svelte.js";

  let {
    item,
    library,
    onStart,
    onCreatureImportBusyChange = () => {},
  }: {
    item: StoredAdventurePackage;
    library: AdventurePackageLibrary;
    onStart: (
      pkg: AdventureJsonV1,
      hash: string,
      startSceneId?: string,
    ) => void;
    onCreatureImportBusyChange?: (busy: boolean) => void;
  } = $props();

  const pinned = $derived(library.pinnedByHash.get(item.hash) ?? []);
  const latestPinned = $derived(pinned[0]);
  const candidates = $derived(startSceneCandidates(item.package));
  const hasCreatures = $derived.by(() => {
    const actorIds = new Set(item.package.actors.map((actor) => actor.id));
    return item.package.encounters.some((encounter) =>
      (encounter.actorIds ?? []).some((id) => actorIds.has(id)),
    );
  });
  let creatureDialogOpen = $state(false);
  const hash8 = $derived(item.hash.slice(0, 8));
  let selected = $state(0);

  function start() {
    if (candidates.length > 1) {
      onStart(item.package, item.hash, candidates[selected]?.id);
    } else {
      onStart(item.package, item.hash);
    }
  }
</script>

<li
  class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-theme-border bg-theme-surface p-3"
  data-testid="approved-package-item-{item.package.id}-{item.hash.slice(0, 8)}"
>
  <div class="min-w-0 flex-1 basis-60 space-y-2">
    <AdventurePackageCard pkg={item.package} />
    {#if candidates.length > 1}
      <ApprovedAdventureStartPicker
        packageId={item.package.id}
        hash={item.hash}
        {hash8}
        {candidates}
        bind:selected
      />
    {/if}
    <p class="font-mono text-xs break-all text-theme-text">
      {item.package.id} v{item.package.version} · {item.hash.slice(0, 12)}
    </p>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    {#if latestPinned}
      <button
        type="button"
        data-testid="approved-package-resume-{item.package.id}-{item.hash.slice(
          0,
          8,
        )}"
        disabled={library.resumingId !== null}
        onclick={() => void library.resume(latestPinned)}
        class="min-h-10 rounded-lg border border-theme-primary/50 bg-theme-surface px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {library.resumingId === latestPinned.id
          ? "Resuming…"
          : `Resume (${latestPinned.title})`}
      </button>
    {/if}
    <button
      type="button"
      data-testid="approved-package-start-{item.package.id}-{item.hash.slice(
        0,
        8,
      )}"
      onclick={start}
      class="min-h-10 rounded-lg bg-theme-primary px-3 py-1.5 text-sm font-semibold text-theme-on-primary transition hover:opacity-90"
    >
      Start new session
    </button>
    {#if hasCreatures}
      <button
        type="button"
        data-testid="approved-package-creatures-{item.package.id}-{hash8}"
        onclick={() => (creatureDialogOpen = true)}
        class="min-h-10 rounded-lg border border-theme-text px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10"
      >
        Create creature entries
      </button>
    {/if}
    <button
      type="button"
      data-testid="approved-package-remove-{item.package.id}-{item.hash.slice(
        0,
        8,
      )}"
      disabled={library.removingHash !== null}
      onclick={() => void library.remove(item)}
      class="min-h-10 rounded-lg border border-theme-border px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {library.removingHash === item.hash ? "Removing…" : "Remove version"}
    </button>
  </div>
  {#if creatureDialogOpen}
    <AdventureCreatureImportDialog
      {item}
      onClose={() => (creatureDialogOpen = false)}
      onBusyChange={onCreatureImportBusyChange}
    />
  {/if}
</li>
