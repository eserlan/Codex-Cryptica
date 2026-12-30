<script lang="ts">
  let {
    testid,
    busy,
    disabled,
    className,
    onclick,
  }: {
    testid: string;
    busy: boolean;
    disabled: boolean;
    className: string;
    onclick: () => void;
  } = $props();
</script>

<button
  type="button"
  class={className}
  data-testid={testid}
  aria-busy={busy}
  {disabled}
  {onclick}
>
  <span
    aria-hidden="true"
    class={busy
      ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
      : "icon-[lucide--download] h-4 w-4"}
  ></span>
  {busy ? "Compiling…" : "Export .v1.json"}
</button>
