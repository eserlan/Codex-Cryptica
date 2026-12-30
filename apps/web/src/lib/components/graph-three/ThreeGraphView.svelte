<script lang="ts">
  import GraphView from "#lib/components/GraphView.svelte";
  import { loadThreeRenderer } from "./load-three-renderer";

  let { selectedId = $bindable(null) }: { selectedId: string | null } =
    $props();
</script>

<GraphView
  bind:selectedId
  loadRenderer={() => loadThreeRenderer({ anyDevice: true })}
  coveredByWorldPage={false}
/>
