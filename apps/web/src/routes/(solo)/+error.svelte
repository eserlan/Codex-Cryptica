<script lang="ts">
  import { page } from "$app/state";
  import { basePath } from "#lib/utils/base-path.js";
</script>

<main
  id="solo-adventure-main"
  tabindex="-1"
  role="alert"
  data-testid="solo-adventure-route-error"
  class="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-8 text-theme-text focus:outline-none"
>
  <section
    class="space-y-4 rounded-xl border border-theme-danger bg-theme-surface p-6"
  >
    <h1 class="font-header text-xl font-bold text-theme-text">
      {page.status}
    </h1>
    <p class="text-sm text-theme-text">
      {page.error?.message || "Something went wrong."}
    </p>
    <div class="flex flex-wrap gap-3">
      <a
        href="{basePath()}/play/solo"
        class="inline-flex min-h-11 items-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        Solo library
      </a>
      <a
        href="{basePath()}/play"
        class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      >
        Back to Play
      </a>
    </div>
  </section>
</main>
