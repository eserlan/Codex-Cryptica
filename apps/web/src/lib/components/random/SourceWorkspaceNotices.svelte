<script lang="ts">
  import type { RandomSource } from "random-source-engine";
  import StateBanner from "#lib/components/ui/StateBanner.svelte";

  let {
    source,
    deleteImpact,
    pendingRename,
    onDelete,
    onCancelDelete,
    onRename,
    onCancelRename,
  }: {
    source: RandomSource;
    deleteImpact?: RandomSource[];
    pendingRename?: { name: string; referencedBy: RandomSource[] };
    onDelete: (source: RandomSource) => void;
    onCancelDelete: () => void;
    onRename: (name: string) => void;
    onCancelRename: () => void;
  } = $props();

  const deleteMessage = $derived.by(() => {
    if (!deleteImpact) return "";
    if (deleteImpact.length === 0) {
      return `Delete "${source.name}"? This cannot be undone.`;
    }
    const names = deleteImpact.map((s) => s.name).join(", ");
    const verb = deleteImpact.length === 1 ? "refers" : "refer";
    return `${names} ${verb} to "${source.name}". Deleting it leaves those references unresolved.`;
  });

  const renameMessage = $derived.by(() => {
    if (!pendingRename) return "";
    const names = pendingRename.referencedBy.map((s) => s.name).join(", ");
    const verb = pendingRename.referencedBy.length === 1 ? "refers" : "refer";
    return `${names} ${verb} to "${source.name}" by name. Renaming it to "${pendingRename.name}" leaves those references pointing at nothing.`;
  });
</script>

{#if deleteImpact}
  <StateBanner
    variant="error"
    message={deleteMessage}
    actionLabel="Delete"
    actionTestId="confirm-delete"
    onAction={() => onDelete(source)}
    secondaryActionLabel="Keep it"
    onSecondaryAction={onCancelDelete}
    data-testid="delete-impact"
    class="mb-3"
  />
{/if}

{#if pendingRename}
  <StateBanner
    variant="warning"
    message={renameMessage}
    actionLabel="Rename anyway"
    actionTestId="confirm-rename"
    onAction={() => onRename(pendingRename.name)}
    secondaryActionLabel="Keep the name"
    onSecondaryAction={onCancelRename}
    data-testid="rename-impact"
    class="mb-3"
  />
{/if}
