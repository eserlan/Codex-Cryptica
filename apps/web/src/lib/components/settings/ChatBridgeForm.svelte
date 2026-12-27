<script lang="ts">
  let {
    vaultName,
    onStart,
  }: { vaultName: string; onStart: (password: string) => void } = $props();

  let password = $state("");

  function start(event: SubmitEvent) {
    event.preventDefault();
    const secret = password.trim();
    if (!secret) return;
    password = "";
    onStart(secret);
  }
</script>

<p class="text-sm leading-relaxed text-chrome-text/70">
  Let ChatGPT search and read every entry in <strong>{vaultName}</strong>,
  including drafts and entries hidden from players. It cannot change them. What
  it reads goes through our relay to OpenAI. The separate GM-only lore field is
  never sent.
</p>

<form class="space-y-4" onsubmit={start}>
  <label class="block text-sm font-semibold text-chrome-text">
    Trial password
    <input
      type="password"
      bind:value={password}
      autocomplete="off"
      class="mt-1 min-h-11 w-full rounded border border-chrome-border bg-chrome-bg px-3 text-sm font-normal text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
    />
  </label>

  <button
    type="submit"
    disabled={!password.trim()}
    class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent disabled:cursor-not-allowed disabled:opacity-50"
    >Get a pairing code</button
  >
</form>
