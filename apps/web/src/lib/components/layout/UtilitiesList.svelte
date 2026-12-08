<script lang="ts">
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { utilityGroups } from "./utility-items";
  import NavSheet from "./NavSheet.svelte";

  const groups = $derived(utilityGroups());
  const opener = '[data-testid="activity-bar-utilities"], [data-cif-off]';
</script>

<NavSheet
  name="utilities"
  title="Utilities"
  {groups}
  openerSelector={opener}
  close={() => modalUIStore.closeUtilities()}
/>
