<script lang="ts">
  import { leaveLiveSession } from "./leave-session";

  let { class: className }: { class: string } = $props();
</script>

<button
  type="button"
  class="touch-target flex shrink-0 items-center justify-center {className}"
  onclick={() => void leaveLiveSession()}
  aria-label="Leave session"
  title="Leave session"
  data-testid="leave-session-button"
>
  <span class="icon-[lucide--log-out] h-5 w-5" aria-hidden="true"></span>
</button>
