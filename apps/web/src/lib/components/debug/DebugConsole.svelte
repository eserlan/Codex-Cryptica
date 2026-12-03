<script lang="ts">
  import { debugStore } from "#lib/stores/debug.svelte.js";
  import { fade } from "svelte/transition";

  let isOpen = $state(false);
  // Use direct signal access
  let logs = $derived(debugStore.logs);

  const copyLogsToClipboard = () => {
    const logText = logs
      .map((log) => {
        let dataStr = "";
        if (log.data) {
          try {
            dataStr = JSON.stringify(log.data, null, 2);
          } catch {
            dataStr = "[Unserializable data]";
          }
        }
        return `[${new Date(log.timestamp).toLocaleTimeString()}] [${log.level.toUpperCase()}] ${
          log.message
        } ${dataStr}`;
      })
      .reverse()
      .join("\n");

    navigator.clipboard.writeText(logText).catch((err) => {
      console.error("Failed to copy logs: ", err);
    });
  };
</script>

{#if logs.length > 0}
  <div
    class="fixed bottom-20 md:bottom-4 right-[calc(1rem+100px)] z-[9999] flex flex-col items-end gap-2 font-mono"
  >
    <button
      type="button"
      class="touch-target bg-black/80 text-white px-3 py-1 rounded text-xs border border-white/20 hover:bg-white/10 transition-colors shadow-lg"
      onclick={() => (isOpen = !isOpen)}
    >
      {isOpen ? "Close Debug" : "Debug Log"}
      ({logs.length})
    </button>

    {#if isOpen}
      <div
        transition:fade={{ duration: 150 }}
        class="bg-black/95 text-white p-4 rounded-lg w-[90vw] max-w-lg max-h-[60vh] overflow-y-auto border border-white/20 shadow-2xl text-micro"
      >
        <div
          class="flex justify-between items-center mb-2 pb-2 border-b border-white/10"
        >
          <span
            class="font-bold text-xs uppercase tracking-widest text-white/60"
            >Console Output</span
          >
          <div class="flex gap-2">
            <button
              type="button"
              class="bg-white/10 text-white/70 hover:bg-white/20 hover:text-white px-2 py-0.5 rounded text-micro uppercase font-bold border border-white/20 transition-colors"
              onclick={copyLogsToClipboard}
            >
              Copy All
            </button>
            <button
              type="button"
              class="bg-white/10 text-white/70 hover:bg-white/20 hover:text-white px-2 py-0.5 rounded text-micro uppercase font-bold border border-white/20 transition-colors"
              onclick={() => debugStore.clear()}
            >
              Clear
            </button>
          </div>
        </div>
        <div class="flex flex-col gap-1">
          {#each logs as log, index (`${log.timestamp}-${index}`)}
            <div class="flex gap-2 border-b border-white/5 pb-1 last:border-0">
              <span class="text-white whitespace-nowrap">
                {new Date(log.timestamp).toLocaleTimeString()}
              </span>
              <span
                class="{log.level === 'error'
                  ? 'text-red-400 font-bold'
                  : log.level === 'warn'
                    ? 'text-amber-400'
                    : 'text-white/50'} uppercase w-10 shrink-0"
              >
                {log.level}
              </span>
              <span class="break-words flex-1 min-w-0">
                {log.message}
                {#if log.data}
                  <div class="relative mt-1">
                    <pre
                      class="bg-white/5 p-2 rounded overflow-x-auto text-white/60 max-h-32 text-micro">{JSON.stringify(
                        log.data,
                        null,
                        2,
                      )}</pre>
                    <button
                      type="button"
                      class="absolute top-1 right-1 bg-white/10 hover:bg-white/20 text-white/60 hover:text-white text-nano px-1.5 py-0.5 rounded transition-colors"
                      onclick={() => {
                        try {
                          navigator.clipboard.writeText(
                            JSON.stringify(log.data, null, 2),
                          );
                        } catch (e) {
                          console.error("Failed to copy data", e);
                        }
                      }}
                    >
                      Copy JSON
                    </button>
                  </div>
                {/if}
              </span>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}
