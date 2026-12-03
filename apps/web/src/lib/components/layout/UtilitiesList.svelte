<script lang="ts">
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { utilityGroups } from "./utility-items";
  import NavSheet from "./NavSheet.svelte";

  const groups = $derived(utilityGroups());
</script>

<NavSheet
  name="utilities"
  title="Utilities"
  {groups}
  openerTestId="activity-bar-utilities"
  close={() => modalUIStore.closeUtilities()}
/>
