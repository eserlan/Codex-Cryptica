<script lang="ts">
  /**
   * Unmet artwork demand (#5868): the same ranking as
   * `scripts/artwork-backlog.ts --priority`, computed in the browser from the
   * admin demand export. Weights change scores only, never stored counts.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import {
    DEFAULT_DEFICIENCY_FACTORS,
    DEFAULT_DEMAND_WEIGHTS,
    MAX_DEMAND_WEIGHT,
    prepareArtworkDemand,
    rankPreparedDemand,
    readyArtworkCatalogue,
    type ArtProposal,
    type DemandOpportunity,
    type DemandOrigin,
    type DemandPriorityFilters,
    type UnmetQuality,
  } from "@codex/adventure-artwork-engine/curation";
  import {
    ARTWORK_MATCHER_VERSION,
    type ArtworkDemandType,
  } from "@codex/adventure-artwork-engine/demand";
  import ArtworkDemandStatusNotice from "./ArtworkDemandStatusNotice.svelte";
  import ArtworkIdentityDemandPanel from "./ArtworkIdentityDemandPanel.svelte";
  import {
    withArtworkVocabulary,
    type ArtworkVocabulary,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import {
    opportunityToProposal,
    type ArtworkDemandTotals,
  } from "#lib/services/admin/artwork-curation.js";

  type Report = ReturnType<typeof rankPreparedDemand>;
  type ReadyCatalogue = Extract<
    Awaited<ReturnType<typeof readyArtworkCatalogue>>,
    { status: "ready" }
  >;

  let {
    rows,
    assets,
    catalogue,
    totals,
    truncated = false,
    unmetTruncated,
    vocabulary,
    vocabularies,
    identityDemand,
    onopenstudio,
  }: {
    rows: readonly unknown[];
    assets: readonly ArtworkAsset[];
    /** Null until the bundled catalogue fingerprint is ready. */
    catalogue: ReadyCatalogue | null;
    totals?: ArtworkDemandTotals;
    truncated?: boolean;
    unmetTruncated?: boolean;
    /** The live release `assets` carry the tags of. Omit for the built-in one. */
    vocabulary?: ArtworkVocabulary;
    /** Releases that demand rows name, by fingerprint. */
    vocabularies?: ReadonlyMap<string, ArtworkVocabulary>;
    /** Optional `#5960` aggregate identity-demand export. */
    identityDemand?: unknown;
    /** Opens an actionable unmet opportunity row in the Artwork Studio. */
    onopenstudio?: (proposal: ArtProposal) => void;
  } = $props();

  let origin = $state<"" | DemandOrigin>("");
  let type = $state("");
  let requestedGenre = $state("");
  let quality = $state<"" | UnmetQuality>("");
  let matcherVersion = $state("");
  let generated = $state<number>(DEFAULT_DEMAND_WEIGHTS.generated);
  let encountered = $state<number>(DEFAULT_DEMAND_WEIGHTS.encountered);
  let missing = $state<number>(DEFAULT_DEFICIENCY_FACTORS.missing * 100);
  let fallback = $state<number>(DEFAULT_DEFICIENCY_FACTORS.fallback * 100);
  let partial = $state<number>(DEFAULT_DEFICIENCY_FACTORS.partial * 100);

  function resetWeights() {
    generated = DEFAULT_DEMAND_WEIGHTS.generated;
    encountered = DEFAULT_DEMAND_WEIGHTS.encountered;
    missing = DEFAULT_DEFICIENCY_FACTORS.missing * 100;
    fallback = DEFAULT_DEFICIENCY_FACTORS.fallback * 100;
    partial = DEFAULT_DEFICIENCY_FACTORS.partial * 100;
  }

  // Matching runs once per load; weight and filter edits only re-rank.
  const prepared = $derived.by(() => {
    if (!catalogue) return null;
    const prepare = () =>
      prepareArtworkDemand(
        rows,
        assets,
        catalogue,
        vocabularies,
        identityDemand,
      );
    return vocabulary ? withArtworkVocabulary(vocabulary, prepare) : prepare();
  });
  const invalidWeights = `Weights must be between 0 and ${MAX_DEMAND_WEIGHT}; factors between 0% and 100%.`;
  const result = $derived.by(() => {
    if (!prepared) return { report: null, error: "" };
    // A cleared number input binds null: report it rather than using a default.
    const values = [generated, encountered, missing, fallback, partial];
    if (!values.every((v) => typeof v === "number" && Number.isFinite(v)))
      return { report: null, error: invalidWeights };
    const filters: DemandPriorityFilters = {
      ...(origin ? { origin } : {}),
      ...(type ? { type: type as ArtworkDemandType } : {}),
      ...(requestedGenre
        ? {
            requestedGenre:
              requestedGenre as DemandPriorityFilters["requestedGenre"],
          }
        : {}),
      ...(quality ? { quality } : {}),
      ...(matcherVersion ? { matcherVersion: Number(matcherVersion) } : {}),
    };
    try {
      return {
        report: rankPreparedDemand(prepared, {
          filters,
          weights: { generated, encountered },
          deficiency: {
            missing: missing / 100,
            fallback: fallback / 100,
            partial: partial / 100,
          },
        }),
        error: "",
      };
    } catch {
      return { report: null, error: invalidWeights };
    }
  });
  const report = $derived(result.report);
  const proposalsByKey = $derived.by(() => {
    const map = new Map<string, ArtProposal | null>();
    if (!report || !onopenstudio) return map;
    for (const item of [...report.top, ...report.rawTop]) {
      if (!map.has(item.key)) {
        map.set(item.key, opportunityToProposal(item, vocabulary));
      }
    }
    return map;
  });
  const delivered = $derived(totals?.delivered ?? 0);
  const olderMatcherVersions = $derived(
    prepared?.matcherBreakdown.olderVersions ?? [],
  );
  const genres = $derived([
    ...new Set([
      ...(report?.coverage ?? []).map((cell) => cell.requestedGenre),
      ...(report?.identityReport?.summary.genres ?? []),
    ]),
  ]);

  const scoreCellClass = $derived(
    onopenstudio ? "py-1 pr-2 text-right" : "py-1 text-right",
  );
  const pct = (value: number | null) =>
    value === null ? "n/a" : `${Math.round(value * 100)}%`;
  const subject = (o: DemandOpportunity) => o.cues.join(", ") || "no cues";
  const inputClass =
    "rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text";
</script>

{#snippet diagnosticsAndCoverage(current: Report)}
  <div class="text-xs text-theme-text" data-testid="priority-diagnostics">
    <h3 class="mb-1 text-sm font-semibold">Outside the score</h3>
    <p>
      {current.diagnostics.observations["historical-unknown"]} historical or unknown
      · {current.diagnostics.observations.delivery} image delivery · {current
        .diagnostics.observations["private-or-override"]} private or saved choice
      · {current.diagnostics.observations["vocabulary-or-detection"]} vocabulary or
      detection · {current.diagnostics.observations["unsupported-genre"]} unsupported
      genre · {current.diagnostics.observations["non-evaluable"]} non-evaluable ·
      {current.diagnostics.observations.invalid} invalid · {current.diagnostics
        .rejectedRows} rows rejected.
    </p>
    <p>
      No public art yet: {current.genresWithoutArt.join(", ") || "none"}. Themes
      without a reviewed genre never report, which is not the same as no demand.
    </p>
  </div>
  <div>
    <h3 class="mb-1 text-sm font-semibold text-theme-text">
      Coverage by requested genre and subject type
    </h3>
    <div class="overflow-x-auto">
      <table
        class="w-full text-left text-xs text-theme-text"
        aria-label="Coverage"
      >
        <thead>
          <tr class="border-b border-theme-text">
            <th class="py-1 pr-2">Genre</th>
            <th class="py-1 pr-2">Type</th>
            <th class="py-1 pr-2 text-right">Missing</th>
            <th class="py-1 pr-2 text-right">Fallback</th>
            <th class="py-1 pr-2 text-right">Partial</th>
            <th class="py-1 pr-2 text-right">Exact</th>
            <th class="py-1 text-right">Excluded</th>
          </tr>
        </thead>
        <tbody>
          {#each current.coverage as cell (cell.requestedGenre + cell.type)}
            <tr class="border-b border-theme-text/20">
              <td class="py-1 pr-2">{cell.requestedGenre}</td>
              <td class="py-1 pr-2">{cell.type}</td>
              <td class="py-1 pr-2 text-right">{cell.missing}</td>
              <td class="py-1 pr-2 text-right">{cell.fallback}</td>
              <td class="py-1 pr-2 text-right">{cell.partial}</td>
              <td class="py-1 pr-2 text-right">{cell.exact}</td>
              <td class="py-1 text-right">{cell.excluded}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{/snippet}

{#snippet opportunityRow(item: DemandOpportunity, index: number)}
  {@const proposal = onopenstudio
    ? (proposalsByKey.get(item.key) ?? null)
    : null}
  <tr class="border-b border-theme-text/20" data-testid="opportunity">
    <td class="py-1 pr-2">{index + 1}</td>
    <td class="py-1 pr-2">
      <span class="font-semibold">{item.type}</span>
      · {subject(item)}
    </td>
    <td class="py-1 pr-2">
      {item.requestedGenre} / {item.matchedGenres.join(", ") || "none"}
    </td>
    <td class="py-1 pr-2 text-right">{item.observations.generated}</td>
    <td class="py-1 pr-2 text-right">{item.observations.encountered}</td>
    <td class="py-1 pr-2">
      {item.byQuality.missing} / {item.byQuality.fallback} / {item.byQuality
        .partial}
    </td>
    <td class="py-1 pr-2 text-right">
      {item.weighted.generated} + {item.weighted.encountered}
    </td>
    <td class="{scoreCellClass} font-semibold">{item.score}</td>
    {#if onopenstudio}
      <td class="py-1 pl-2 text-right">
        {#if proposal}
          <button
            type="button"
            class="inline-flex items-center gap-1 whitespace-nowrap rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-xs text-theme-text hover:underline"
            onclick={() => onopenstudio(proposal)}
          >
            <span class="icon-[lucide--sparkles] h-3 w-3" aria-hidden="true"
            ></span>
            Open in Studio
          </button>
        {/if}
      </td>
    {/if}
  </tr>
{/snippet}

{#snippet opportunityTable(items: readonly DemandOpportunity[], label: string)}
  {#if items.length === 0}
    <p class="text-xs text-theme-text">No unmet demand in this view.</p>
  {:else}
    <div class="overflow-x-auto">
      <table
        class="w-full text-left text-xs text-theme-text"
        aria-label={label}
      >
        <thead>
          <tr class="border-b border-theme-text">
            <th class="py-1 pr-2">#</th>
            <th class="py-1 pr-2">Subject</th>
            <th class="py-1 pr-2">Requested / matched genre</th>
            <th class="py-1 pr-2 text-right">Generated</th>
            <th class="py-1 pr-2 text-right">Encountered</th>
            <th class="py-1 pr-2">Quality (missing / fallback / partial)</th>
            <th class="py-1 pr-2 text-right">Weighted gen. + enc.</th>
            <th class={scoreCellClass}>Score</th>
            {#if onopenstudio}
              <th class="py-1 pl-2 text-right">Action</th>
            {/if}
          </tr>
        </thead>
        <tbody>
          {#each items as item, index (item.key)}
            {@render opportunityRow(item, index)}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/snippet}

<section class="mt-3 flex flex-col gap-4" data-testid="artwork-demand-priority">
  <div class="flex flex-wrap items-end gap-3 text-xs">
    <label class="flex flex-col gap-1">
      Origin
      <select bind:value={origin} class={inputClass}>
        <option value="">Combined</option>
        <option value="public-generator">Generator only</option>
        <option value="adventure">Adventure only</option>
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Subject type
      <select bind:value={type} class={inputClass}>
        <option value="">All</option>
        {#each report?.subjectTypes ?? [] as value (value)}
          <option {value}>{value}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Requested genre
      <select bind:value={requestedGenre} class={inputClass}>
        <option value="">All</option>
        {#each genres as value (value)}
          <option {value}>{value}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Current quality
      <select bind:value={quality} class={inputClass}>
        <option value="">All</option>
        <option value="missing">Missing</option>
        <option value="fallback">Generic fallback</option>
        <option value="partial">Partial</option>
        <option value="exact">Exact</option>
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Matcher version
      <select bind:value={matcherVersion} class={inputClass}>
        <option value="">All versions</option>
        <option value={String(ARTWORK_MATCHER_VERSION)}>
          v{ARTWORK_MATCHER_VERSION} (current)
        </option>
        {#each olderMatcherVersions as version (version)}
          <option value={String(version)}>v{version}</option>
        {/each}
      </select>
    </label>
  </div>

  <fieldset class="flex flex-wrap items-end gap-3 text-xs text-theme-text">
    <legend class="mb-1 font-semibold">Weights (scores only)</legend>
    <label class="flex flex-col gap-1">
      Generated ×
      <input
        type="number"
        min="0"
        max={MAX_DEMAND_WEIGHT}
        step="0.5"
        bind:value={generated}
        class="w-20 {inputClass}"
      />
    </label>
    <label class="flex flex-col gap-1">
      Encountered ×
      <input
        type="number"
        min="0"
        max={MAX_DEMAND_WEIGHT}
        step="0.5"
        bind:value={encountered}
        class="w-20 {inputClass}"
      />
    </label>
    <label class="flex flex-col gap-1">
      Missing %
      <input
        type="number"
        min="0"
        max="100"
        step="5"
        bind:value={missing}
        class="w-20 {inputClass}"
      />
    </label>
    <label class="flex flex-col gap-1">
      Fallback %
      <input
        type="number"
        min="0"
        max="100"
        step="5"
        bind:value={fallback}
        class="w-20 {inputClass}"
      />
    </label>
    <label class="flex flex-col gap-1">
      Partial %
      <input
        type="number"
        min="0"
        max="100"
        step="5"
        bind:value={partial}
        class="w-20 {inputClass}"
      />
    </label>
    <button
      type="button"
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline"
      onclick={resetWeights}
    >
      <span class="icon-[lucide--rotate-ccw] h-3 w-3" aria-hidden="true"></span>
      Defaults
    </button>
  </fieldset>

  {#if result.error}
    <p class="text-xs text-theme-text" role="alert">{result.error}</p>
  {/if}

  <ArtworkDemandStatusNotice
    mode="priority"
    {truncated}
    {unmetTruncated}
    matcherVersion={ARTWORK_MATCHER_VERSION}
    matcherBreakdown={report?.matcherBreakdown ?? prepared?.matcherBreakdown}
  />
  {#if !catalogue}
    <p class="text-theme-text">Loading…</p>
  {/if}
  {#if totals}
    <p class="text-xs text-theme-text" data-testid="demand-totals">
      All stored rows: {totals.generated} generated and {totals.encountered}
      encountered demand observations ({totals.attributed} attributed) · {delivered}
      Adventure image delivery events (not demand) · {totals.unknown} historical or
      unknown origin. Counts are observations, not people, image views or accepted
      images.
    </p>
  {/if}

  {#if report}
    <p class="text-xs text-theme-text" data-testid="priority-summary">
      In this view: {report.totals.observations.generated} generated ·
      {report.totals.observations.encountered} encountered ·
      {report.totals.unmetObservations} not exactly covered · score {report
        .totals.score.total} · generator share {pct(
        report.influence.generatedShare,
      )} · largest opportunity {pct(report.influence.largestOpportunityShare)} of
      the score.
    </p>

    <div>
      <h3 class="mb-1 text-sm font-semibold text-theme-text">
        Top {report.top.length} of {report.totalOpportunities} unmet opportunities
      </h3>
      {@render opportunityTable(report.top, "Weighted unmet opportunities")}
    </div>

    <div>
      <h3 class="mb-1 text-sm font-semibold text-theme-text">
        Raw unmet observations
      </h3>
      {@render opportunityTable(report.rawTop, "Raw unmet observations")}
    </div>

    <div class="text-xs text-theme-text">
      <h3 class="mb-1 text-sm font-semibold">Sensitivity</h3>
      <ul class="list-disc pl-4">
        {#each report.sensitivity as scenario (scenario.label)}
          <li>
            {scenario.label}: {scenario.entered.length} enter and {scenario.left
              .length} leave the top {report.top
              .length}{#if scenario.entered.length}
              ({scenario.entered.join(", ")}){/if}.
          </li>
        {/each}
      </ul>
    </div>

    <div class="text-xs text-theme-text">
      <h3 class="mb-1 text-sm font-semibold">Weighting rationale</h3>
      <ul class="list-disc pl-4">
        <li>{report.rationale.generated}</li>
        <li>{report.rationale.encountered}</li>
        <li>{report.rationale.deficiency}</li>
        <li>{report.rationale.deferred}</li>
      </ul>
    </div>

    {@render diagnosticsAndCoverage(report)}

    <ArtworkIdentityDemandPanel
      report={report.identityReport ?? null}
      originFilter={origin}
      genreFilter={requestedGenre}
      {vocabulary}
      {onopenstudio}
    />
  {/if}
</section>
