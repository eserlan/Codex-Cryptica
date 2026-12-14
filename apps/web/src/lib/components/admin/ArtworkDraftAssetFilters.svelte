<script lang="ts">
  /** Search and facet filter bar for draft catalogue assets. */
  let {
    query = $bindable(""),
    typeFilter = $bindable(""),
    genreFilter = $bindable(""),
    sourceFilter = $bindable<"" | "seed" | "studio">(""),
    statusFilter = $bindable<"" | "active" | "withdrawn">(""),
    types,
    genres,
    hasSourceColumn,
    onresetpage,
  }: {
    query: string;
    typeFilter: string;
    genreFilter: string;
    sourceFilter: "" | "seed" | "studio";
    statusFilter: "" | "active" | "withdrawn";
    types: readonly string[];
    genres: readonly string[];
    hasSourceColumn: boolean;
    onresetpage: () => void;
  } = $props();
</script>

<div class="flex flex-wrap items-center gap-2">
  <input
    type="search"
    bind:value={query}
    oninput={onresetpage}
    placeholder="Search id or alt text…"
    aria-label="Search artwork"
    class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
  />
  <select
    bind:value={typeFilter}
    onchange={onresetpage}
    aria-label="Filter by type"
    class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
  >
    <option value="">All types</option>
    {#each types as type (type)}
      <option value={type}>{type}</option>
    {/each}
  </select>
  <select
    bind:value={genreFilter}
    onchange={onresetpage}
    aria-label="Filter by genre"
    class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
  >
    <option value="">All genres</option>
    {#each genres as genre (genre)}
      <option value={genre}>{genre}</option>
    {/each}
  </select>
  {#if hasSourceColumn}
    <select
      bind:value={sourceFilter}
      onchange={onresetpage}
      aria-label="Filter by source"
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    >
      <option value="">All sources</option>
      <option value="seed">seed</option>
      <option value="studio">studio</option>
    </select>
  {/if}
  <select
    bind:value={statusFilter}
    onchange={onresetpage}
    aria-label="Filter by status"
    class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
  >
    <option value="">All statuses</option>
    <option value="active">active</option>
    <option value="withdrawn">withdrawn</option>
  </select>
</div>
