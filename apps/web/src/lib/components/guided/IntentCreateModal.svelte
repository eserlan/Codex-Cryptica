<script lang="ts">
  import { onDestroy } from "svelte";
  import type { IntentCategory } from "generator-engine";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import {
    readQuickCreatePreference,
    resolveIntentContext,
    resolveQuickCreateSpec,
    writeQuickCreatePreference,
  } from "./contextual-intent-helper";
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import { isVaultReadyForGenerators } from "#lib/stores/vault/readiness.js";

  let initialPrompt = $state("");
  let quickCreate = $state(readQuickCreatePreference());
  let isCreating = $state(false);
  let createError = $state<string | null>(null);
  let createGeneration = 0;
  let isUnmounted = false;

  onDestroy(() => {
    isUnmounted = true;
    createGeneration += 1;
  });

  const INTENTS: Array<{
    category: IntentCategory;
    label: string;
    icon: string;
  }> = [
    { category: "character", label: "Character", icon: "icon-[lucide--user]" },
    { category: "place", label: "Place", icon: "icon-[lucide--map-pin]" },
    { category: "faction", label: "Faction", icon: "icon-[lucide--users]" },
    { category: "event", label: "Event", icon: "icon-[lucide--calendar]" },
    { category: "item", label: "Item", icon: "icon-[lucide--package]" },
    { category: "custom", label: "Custom", icon: "icon-[lucide--sparkles]" },
  ];

  function requestClose() {
    if (isCreating) return;
    createGeneration += 1;
    modalUIStore.closeIntentCreateMenu();
  }

  function toggleQuickCreate() {
    if (isCreating) return;
    quickCreate = !quickCreate;
    createError = null;
    writeQuickCreatePreference(quickCreate);
  }

  function formatCreateError(err: unknown): string {
    return err instanceof Error && err.message
      ? err.message
      : "Could not create entity.";
  }

  function isActiveCreateToken(token: number): boolean {
    return !isUnmounted && token === createGeneration;
  }

  function isCurrentCreateContext(
    token: number,
    originatingVaultId: string | null,
  ): boolean {
    return (
      isActiveCreateToken(token) &&
      vault.activeVaultId === originatingVaultId &&
      isVaultReadyForGenerators(vault) &&
      !vault.isGuest
    );
  }

  async function createBlankEntity(category: IntentCategory) {
    const token = ++createGeneration;
    const originatingVaultId = vault.activeVaultId;
    isCreating = true;
    createError = null;
    try {
      const { entityType, title } = resolveQuickCreateSpec(
        category,
        initialPrompt,
      );
      const id = await vault.createEntity(entityType, title);
      if (!isCurrentCreateContext(token, originatingVaultId)) return;
      vault.selectedEntityId = id;
      createGeneration += 1;
      modalUIStore.closeIntentCreateMenu();
    } catch (err: unknown) {
      if (!isCurrentCreateContext(token, originatingVaultId)) return;
      createError = formatCreateError(err);
    } finally {
      if (isActiveCreateToken(token)) {
        isCreating = false;
      }
    }
  }

  function launchGenerator(category: IntentCategory) {
    const selectedId = vault.selectedEntityId;
    const activeEntity = selectedId ? vault.entities[selectedId] : null;
    const context = resolveIntentContext(category, {
      activeEntity: activeEntity
        ? {
            id: activeEntity.id,
            title: activeEntity.title,
            type: activeEntity.type,
          }
        : null,
    });

    requestClose();

    const promptText = initialPrompt.trim() || null;

    if (context.generatorId) {
      modalUIStore.openIntentGeneratorWorkflow(
        context.generatorId,
        context.sourceEntityId,
        promptText,
      );
    } else if (context.sourceEntityId) {
      modalUIStore.openGeneratorWorkflowForEntity(context.sourceEntityId);
    } else {
      modalUIStore.openGeneratorWorkflow();
    }
  }

  async function selectIntent(category: IntentCategory) {
    if (isCreating) return;
    if (!isVaultReadyForGenerators(vault) || vault.isGuest) {
      requestClose();
      return;
    }

    if (quickCreate) {
      await createBlankEntity(category);
      return;
    }

    launchGenerator(category);
  }
</script>

<ModalShell
  open={true}
  onClose={requestClose}
  dismissible={!isCreating}
  labelledBy="intent-create-title"
  backdropClass="bg-black/60 backdrop-blur-md"
  zIndexClass="z-[200]"
  class="bg-theme-surface border border-theme-border rounded-xl"
  maxWidthClass="max-w-md"
>
  <div data-testid="intent-create-modal" class="contents">
    <div
      class="p-4 border-b border-theme-border flex items-center justify-between"
    >
      <h2
        id="intent-create-title"
        class="text-sm font-bold uppercase tracking-widest text-theme-text font-header"
      >
        What do you want to create?
      </h2>
      <button
        type="button"
        disabled={isCreating}
        onclick={requestClose}
        class="p-1.5 rounded-lg hover:bg-theme-bg text-theme-text transition-colors disabled:cursor-not-allowed"
        aria-label="Close"
      >
        <span class="icon-[lucide--x] w-4 h-4" aria-hidden="true"></span>
      </button>
    </div>

    <div class="p-4 space-y-4">
      <div>
        <label for="intent-prompt-input" class="sr-only">
          {quickCreate ? "Entity title (optional)" : "Prompt or concept"}
        </label>
        <div class="relative">
          <span
            class="{quickCreate
              ? 'icon-[lucide--file-plus]'
              : 'icon-[lucide--sparkles]'} w-4 h-4 text-theme-muted absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          ></span>
          <input
            id="intent-prompt-input"
            type="text"
            bind:value={initialPrompt}
            oninput={() => {
              createError = null;
            }}
            placeholder={quickCreate
              ? "Entity title (optional)..."
              : "Optional prompt, name, or keywords..."}
            data-testid="intent-prompt-input"
            class="w-full pl-9 pr-3 py-2 text-sm bg-theme-bg border border-theme-border rounded-lg text-theme-text placeholder:text-theme-muted focus:outline-none focus:border-theme-primary transition-colors"
            onkeydown={(e) => {
              if (e.key === "Enter") {
                void selectIntent("character");
              }
            }}
          />
        </div>
      </div>

      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={quickCreate}
          disabled={isCreating}
          onclick={toggleQuickCreate}
          data-testid="intent-quick-create-toggle"
          class="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-theme-text/75 bg-theme-bg/40 hover:border-theme-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary transition-colors text-left text-theme-text disabled:cursor-not-allowed"
        >
          <span class="flex items-center gap-2 text-xs font-medium">
            <span
              class="icon-[lucide--file-plus] w-4 h-4 text-theme-muted"
              aria-hidden="true"
            ></span>
            <span>Quick create (blank)</span>
          </span>
          <span
            aria-hidden="true"
            class={[
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
              quickCreate
                ? "bg-theme-primary border-theme-primary"
                : "bg-theme-bg border-theme-text/75",
            ]}
          >
            <span
              class={[
                "inline-block h-3.5 w-3.5 rounded-full transition-transform",
                quickCreate
                  ? "translate-x-4 bg-theme-on-primary"
                  : "translate-x-0.5 bg-theme-muted",
              ]}
            ></span>
          </span>
        </button>
      </div>

      {#if createError}
        <p
          role="alert"
          data-testid="intent-create-error"
          class="text-xs text-theme-text bg-theme-danger/10 border border-theme-danger/40 rounded-lg px-3 py-2"
        >
          {createError}
        </p>
      {/if}

      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {#each INTENTS as intent (intent.category)}
          <button
            type="button"
            disabled={isCreating}
            onclick={() => void selectIntent(intent.category)}
            data-testid={`intent-${intent.category}`}
            class="flex flex-col items-center gap-2 p-4 rounded-xl border border-theme-text/75 bg-theme-bg/40 hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary transition-colors text-theme-text disabled:cursor-not-allowed"
          >
            <span
              class="{intent.icon} w-6 h-6 text-theme-primary"
              aria-hidden="true"
            ></span>
            <span class="text-xs font-bold uppercase tracking-wider"
              >{intent.label}</span
            >
          </button>
        {/each}
      </div>
    </div>
  </div>
</ModalShell>
