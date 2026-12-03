<script lang="ts">
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { prepareRows } from "./prepare-items";
  import NavSheet from "./NavSheet.svelte";

  const groups = $derived([{ rows: prepareRows() }]);
  const opener = '[data-testid="phone-bar-prepare"]';
</script>

<NavSheet
  name="prepare"
  title="Prepare"
  {groups}
  openerSelector={opener}
  close={() => modalUIStore.closePrepare()}
/>
