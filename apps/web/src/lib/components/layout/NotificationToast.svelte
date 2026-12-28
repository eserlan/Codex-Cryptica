<script lang="ts">
  import { fade } from "svelte/transition";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  const notification = $derived(notificationStore.notification);
</script>

{#if notification}
  <div
    role={notification.type === "error" ? "alert" : "status"}
    data-testid="toast-{notification.type}"
    class="fixed top-20 left-1/2 z-[1001] flex w-max max-w-[min(92vw,44rem)] -translate-x-1/2 items-center gap-3 rounded-lg border px-4 py-3 pr-3 shadow-2xl animate-in slide-in-from-top-4 fade-in"
    class:bg-theme-surface={true}
    class:border-theme-primary={notification.type === "success"}
    class:text-theme-primary={notification.type === "success"}
    class:border-blue-500={notification.type === "info"}
    class:text-theme-text={notification.type !== "success"}
    class:border-red-500={notification.type === "error"}
    style:box-shadow="var(--theme-glow)"
    transition:fade
  >
    <span
      class="icon-[lucide--check-circle] h-5 w-5 shrink-0"
      aria-hidden="true"
      class:hidden={notification.type !== "success"}
    ></span>
    <span
      class="icon-[lucide--info] h-5 w-5 shrink-0"
      aria-hidden="true"
      class:text-blue-500={notification.type === "info"}
      class:hidden={notification.type !== "info"}
    ></span>
    <span
      class="icon-[lucide--alert-circle] h-5 w-5 shrink-0"
      aria-hidden="true"
      class:text-red-500={notification.type === "error"}
      class:hidden={notification.type !== "error"}
    ></span>
    <span class="font-body text-sm font-medium">{notification.message}</span>
    {#if notification.persistent}
      <span class="relative ml-1 flex h-2 w-2 shrink-0">
        <span
          class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
          class:bg-theme-primary={notification.type === "success"}
          class:bg-blue-400={notification.type === "info"}
          class:bg-red-500={notification.type === "error"}
        ></span>
        <span
          class="relative inline-flex h-2 w-2 rounded-full"
          class:bg-theme-primary={notification.type === "success"}
          class:bg-blue-400={notification.type === "info"}
          class:bg-red-500={notification.type === "error"}
        ></span>
      </span>
    {/if}
    {#if notification.action}
      <button
        type="button"
        class="min-h-11 shrink-0 rounded-md border border-current/40 px-3 font-body text-xs font-semibold transition hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40 md:min-h-8"
        onclick={() => notificationStore.runNotificationAction()}
      >
        {notification.action.label}
      </button>
    {/if}
    <button
      type="button"
      class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-current/25 opacity-80 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40 md:min-h-8 md:min-w-8"
      aria-label="Dismiss notification"
      title="Dismiss"
      onclick={() => notificationStore.dismissNotification()}
    >
      <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
    </button>
  </div>
{/if}
