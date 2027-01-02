<script lang="ts">
  import { changeIdentityKey, type StoredChange } from "chat-bridge-engine";
  import { chatClientName } from "#lib/config/chat-bridge.js";
  import {
    chatBridgeChanges,
    type ChatBridgeChanges,
  } from "#lib/stores/chat-bridge-changes.svelte.js";
  import {
    describeRelationshipChange,
    formatPendingChangesExport,
  } from "#lib/stores/pending-changes-gate.js";
  import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
  import { downloadText } from "#lib/utils/download.js";

  let {
    changes = chatBridgeChanges,
    clipboard = navigator.clipboard,
    activeVaultId,
  }: {
    changes?: Pick<
      ChatBridgeChanges,
      | "pending"
      | "problems"
      | "waiting"
      | "saving"
      | "isSaving"
      | "add"
      | "useTheirs"
      | "tryAgain"
      | "discard"
    > &
      Partial<Pick<ChatBridgeChanges, "pendingVaultId">> & {
        isCommitting?: (
          change: Pick<StoredChange, "requestId" | "grantId">,
        ) => boolean;
      };
    clipboard?: Pick<Clipboard, "writeText">;
    activeVaultId?: string | null;
  } = $props();

  const FIELDS = { content: "text", gmOnlyLore: "GM-only lore", title: "name" };
  let copied = $state("");
  let copyError = $state(false);
  const button =
    "min-h-11 rounded border border-chrome-muted px-3 text-xs font-semibold text-chrome-text hover:border-chrome-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent disabled:cursor-not-allowed disabled:bg-chrome-bg disabled:text-chrome-muted";

  const MOVE_EXPLAIN: Record<string, string> = {
    missing: "This entry or the destination it moves into no longer exists.",
    cycle: "This move would create a containment cycle.",
    subdirectory:
      "Entries stored in a subfolder cannot be moved to the vault root.",
  };

  const HELD_EXPLAIN: Record<string, string> = {
    ended:
      "The connection that made this change may no longer change this vault, so it was not added.",
    "other-vault": "This change was meant for another vault.",
  };
  const ended = $derived(
    changes.problems.filter(({ problem }) => problem === "ended"),
  );

  const waitingText = $derived.by(() => {
    if (changes.waiting === 0) return "";
    return changes.waiting === 1
      ? "1 change from your chat app is waiting to be saved."
      : `${changes.waiting} changes from your chat app are waiting to be saved.`;
  });

  const MISSING_EXPLAIN: Record<string, string> = {
    edit: "This entry no longer exists.",
    labels: "This entry no longer exists.",
    aliases: "This entry no longer exists.",
    entry: "The entry it belongs inside no longer exists.",
    relationship: "The entry that holds this relationship no longer exists.",
  };

  const CONFLICT_EXPLAIN: Record<string, string> = {
    edit: "You changed this entry too, so your version was kept.",
    labels: "You changed this entry too, so your labels were kept.",
    aliases: "You changed this entry too, so your aliases were kept.",
    entry: "You already have an entry with this name.",
    relationship:
      "This relationship has changed since, so your version was kept.",
  };

  // fallow-ignore-next-line complexity -- Pre-existing problem explanation lookup; covered by ChatBridgeChanges.test.ts.
  function explain(change: StoredChange): string {
    const held = HELD_EXPLAIN[change.problem ?? ""];
    if (held) return held;
    if (change.kind === "edit" && change.problem === "invalid")
      return "This rename could not keep the previous name as an alias (for example, the 16-alias limit was reached or the old name is invalid).";
    if (change.kind === "move")
      return (
        MOVE_EXPLAIN[change.problem ?? ""] ??
        "You changed this entry too, so your version was kept."
      );
    if (change.kind === "image-transfer")
      return "This image upload request could not be completed.";
    const table =
      change.problem === "missing" ? MISSING_EXPLAIN : CONFLICT_EXPLAIN;
    return (
      table[change.kind] ?? "One of the entries it links no longer exists."
    );
  }

  function canRetry(change: StoredChange): boolean {
    if (change.kind === "move") return change.problem === "cycle";
    return (
      change.kind !== "edit" &&
      change.kind !== "labels" &&
      change.kind !== "aliases" &&
      change.kind !== "relationship"
    );
  }

  // fallow-ignore-next-line complexity -- Pre-existing payload text formatter; covered by ChatBridgeChanges.test.ts.
  function textOf(change: StoredChange): string {
    if (change.kind === "edit") {
      if (
        change.edit.field === "title" &&
        change.edit.preserveOldTitleAsAlias
      ) {
        return `${change.edit.body}\n\nAlso keep the current name as an alias.`;
      }
      return change.edit.body;
    }
    if (change.kind === "labels") {
      const added = (change.edit.add ?? []).map((label) => `+${label}`);
      const removed = (change.edit.remove ?? []).map((label) => `-${label}`);
      return [...added, ...removed].join("\n");
    }
    if (change.kind === "aliases") {
      const added = (change.edit.add ?? []).map((alias) => `+${alias}`);
      const removed = (change.edit.remove ?? []).map((alias) => `-${alias}`);
      return [...added, ...removed].join("\n");
    }
    if (change.kind === "move") {
      const from = change.oldParentId ?? "vault root";
      const to = change.newParentId ?? "vault root";
      return `Move from ${from} to ${to}`;
    }
    if (change.kind === "relationship")
      return describeRelationshipChange(change);
    if (change.kind !== "entry") return "";
    const { content, gmOnlyLore } = change.command;
    return [content, gmOnlyLore && "GM-only lore:\n" + gmOnlyLore]
      .filter(Boolean)
      .join("\n\n");
  }

  function headingOf(change: StoredChange): string {
    if (change.kind === "entry") return "New entry: " + change.title;
    if (change.kind === "link") return "New relationship: " + change.title;
    if (change.kind === "relationship") {
      const verb = "deleted" in change.saved ? "Removed" : "Changed";
      return `${verb} relationship: ${change.title} to ${change.targetTitle}`;
    }
    if (change.kind === "image-transfer")
      return "Image request: " + change.title;
    if (change.kind === "labels") return `${change.title} (labels)`;
    if (change.kind === "aliases") return `${change.title} (aliases)`;
    if (change.kind === "move") return `${change.title} (move)`;
    return `${change.title} (${FIELDS[change.edit.field]})`;
  }

  function applyLabelFor(change: StoredChange): string | null {
    if (change.kind === "move") {
      return change.problem === "conflict" ? "Apply move" : null;
    }
    if (change.problem === "missing" || change.problem === "invalid")
      return null;
    if (change.kind === "labels") return "Apply label change";
    if (change.kind === "aliases") return "Apply alias change";
    if (change.kind === "edit") return "Replace mine with this";
    return null;
  }

  /** What the user can do with a change, other than copy or discard it. */
  function actionFor(change: StoredChange) {
    if (change.problem === "other-vault") return null;
    if (change.problem === "ended")
      return { label: "Add to vault", run: () => changes.add([change]) };
    const label = applyLabelFor(change);
    if (label) return { label, run: () => changes.useTheirs(change) };
    return canRetry(change)
      ? { label: "Try again", run: () => changes.tryAgain(change) }
      : null;
  }

  function problemToneClass(change: StoredChange): string {
    return change.problem === "ended" || change.problem === "other-vault"
      ? "text-chrome-muted"
      : "text-chrome-danger";
  }

  function isCommittingChange(
    change: Pick<StoredChange, "requestId" | "grantId">,
  ): boolean {
    return changes.isCommitting
      ? changes.isCommitting(change)
      : changes.isSaving(change);
  }

  async function copy(text: string) {
    try {
      await clipboard.writeText(text);
      copyError = false;
      copied = "Copied.";
    } catch {
      copyError = true;
      copied = "Could not copy. Select the text and copy it yourself.";
    }
  }

  const resolvedVaultId = $derived(
    activeVaultId === undefined
      ? (defaultVault.activeVaultId ?? null)
      : activeVaultId,
  );
  const pendingMatchesActiveVault = $derived(
    resolvedVaultId !== null && changes.pendingVaultId === resolvedVaultId,
  );
  const scopedPending = $derived(
    pendingMatchesActiveVault ? changes.pending : [],
  );
  const exportPreview = $derived(formatPendingChangesExport(scopedPending));
  const hasPending = $derived(
    changes.waiting + changes.problems.length > 0 || scopedPending.length > 0,
  );
  const gmOnlyExportNote = $derived(
    exportPreview.hasGmOnly
      ? "Warning: a saved copy may include GM-only lore, hidden entries, or hidden relationships. Keep it away from players."
      : "",
  );

  function saveCopy() {
    if (!pendingMatchesActiveVault) return;
    const { text, hasGmOnly } = exportPreview;
    if (!text) return;
    downloadText(text, "codex-cryptica-waiting-changes.txt", "text/plain");
    copied = hasGmOnly
      ? "Saved a local copy. Warning: this file may include GM-only secrets — keep it away from players."
      : "Saved a local copy.";
  }
</script>

{#snippet saveCopyButton()}
  <button
    type="button"
    class={button}
    disabled={!exportPreview.text}
    onclick={saveCopy}
  >
    Save a copy
  </button>
{/snippet}

{#snippet copyStatus()}
  <p
    class="text-xs empty:hidden {copyError
      ? 'text-chrome-danger'
      : 'text-chrome-muted'}"
    role={copyError ? "alert" : "status"}
  >
    {copied}
  </p>
{/snippet}

<!-- fallow-ignore-next-line complexity -- Pre-existing problem list template; PR B adds only role=alert and committing notice. -->
{#if waitingText}
  <p class="text-sm text-chrome-muted" role="status">
    {waitingText} Codex Cryptica keeps trying. If you are editing an entry, close
    it so that its changes can be saved.
  </p>
{/if}
{#if hasPending && changes.problems.length === 0}
  <div class="space-y-2">
    <div class="flex flex-wrap gap-2">
      {@render saveCopyButton()}
    </div>
    {#if gmOnlyExportNote}
      <p class="text-xs text-chrome-muted">{gmOnlyExportNote}</p>
    {/if}
    {@render copyStatus()}
  </div>
{/if}
{#if changes.problems.length > 0}
  <section
    aria-labelledby="chat-bridge-changes-heading"
    class="space-y-3 rounded-lg border border-chrome-border bg-chrome-surface p-4"
  >
    <h4
      id="chat-bridge-changes-heading"
      class="text-sm font-semibold text-chrome-text"
    >
      Changes from your chat app that need you
    </h4>
    <div class="flex flex-wrap gap-2">
      {#if ended.length > 1}
        <button
          type="button"
          class={button}
          disabled={changes.saving.size > 0}
          onclick={() => void changes.add(ended)}
          >Add all {ended.length} to vault</button
        >
      {/if}
      {@render saveCopyButton()}
    </div>
    <p class="text-xs text-chrome-muted">{gmOnlyExportNote}</p>
    <ul class="space-y-4">
      {#each changes.problems as change (changeIdentityKey(change.requestId, change.grantId))}
        {@const text = textOf(change)}
        {@const action = actionFor(change)}
        {@const isSaving = changes.isSaving(change)}
        <li class="space-y-2 text-sm text-chrome-text">
          <strong class="block break-words">{headingOf(change)}</strong>
          <span role="alert" class="block text-xs {problemToneClass(change)}"
            >{explain(change)}</span
          >
          {#if text}
            <details>
              <summary class="min-h-11 cursor-pointer py-3 text-xs">
                Show {chatClientName(change.client)}'s version
              </summary>
              <p
                class="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded border border-chrome-border bg-chrome-bg p-3 text-xs"
              >
                {text}
              </p>
            </details>
          {/if}
          <div class="flex flex-wrap gap-2">
            {#if action}
              <button
                type="button"
                class={button}
                disabled={isSaving}
                onclick={() => void action.run()}>{action.label}</button
              >
            {/if}
            {#if text}
              <button
                type="button"
                class={button}
                onclick={() => void copy(text)}>Copy text</button
              >
            {/if}
            <button
              type="button"
              class={button}
              disabled={isSaving}
              onclick={() => void changes.discard(change)}>Discard</button
            >
          </div>
          {#if isCommittingChange(change)}
            <p class="text-xs text-chrome-muted" role="status">
              Write in progress — cannot cancel
            </p>
          {/if}
        </li>
      {/each}
    </ul>
    {@render copyStatus()}
  </section>
{/if}
