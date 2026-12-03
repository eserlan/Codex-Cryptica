<script lang="ts">
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { prepareRows } from "./prepare-items";
  import NavSheet from "./NavSheet.svelte";

  const groups = $derived([{ rows: prepareRows() }]);
</script>

<NavSheet
  name="prepare"
  title="Prepare"
  {groups}
  openerTestId="phone-bar-prepare"
  close={() => modalUIStore.closePrepare()}
/>
