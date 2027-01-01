<script lang="ts">
  import type { OneShotMaterialisePlanResult } from "#lib/services/generators/one-shot-materialise-types.js";
  import { formatMaterialisationWarning } from "./one-shot-completion-actions.js";

  let {
    planResult = undefined,
    planStatus = "ready",
    planError = null,
    spoilerShielded = false,
  }: {
    planResult?: OneShotMaterialisePlanResult;
    planStatus?: "loading" | "ready" | "error";
    planError?: string | null;
    spoilerShielded?: boolean;
  } = $props();

  const isUpdating = $derived(planStatus === "loading");
  const isInitialLoading = $derived(isUpdating && !planResult);
  const errorText = $derived.by(() => {
    if (isInitialLoading || !planError) return null;
    return spoilerShielded
      ? "Could not prepare the adventure import preview. Please retry."
      : planError;
  });

  const validationMessages = $derived.by(() => {
    if (isInitialLoading || errorText || !planResult || planResult.ok) {
      return null;
    }
    if (!spoilerShielded) return planResult.errors.map((err) => err.message);
    if (planResult.errors.some((err) => err.code === "INVALID_PARENT")) {
      return [
        "The selected parent entry is no longer available in this vault.",
      ];
    }
    return [
      "This adventure draft has structural issues that prevent saving. Reveal the full adventure to inspect and fix them.",
    ];
  });

  const readyPlan = $derived(
    !isInitialLoading && !errorText && !validationMessages && planResult?.ok
      ? planResult.plan
      : null,
  );
  const countItems = $derived(
    readyPlan
      ? [
          { label: "New entries", value: readyPlan.summary.createdCount },
          { label: "Reused", value: readyPlan.summary.reusedCount },
          { label: "Connections", value: readyPlan.summary.edgeCount },
          { label: "Hidden GM-only", value: readyPlan.summary.hiddenCount },
        ]
      : [],
  );

  const ariaBusy = $derived<"true" | undefined>(
    isUpdating ? "true" : undefined,
  );
  const noticeBox = $derived.by(() => {
    if (validationMessages) {
      return {
        testId: "one-shot-plan-errors",
        role: "alert" as const,
        title: "Cannot save adventure yet",
        items: validationMessages,
        boxClass:
          "rounded border border-chrome-danger/50 bg-chrome-danger/10 px-3 py-2 text-helper text-chrome-danger",
        titleClass: "font-bold",
      };
    }
    if (readyPlan && readyPlan.warnings.length > 0) {
      return {
        testId: "one-shot-preview-warnings",
        role: undefined,
        title: "Import warnings",
        items: readyPlan.warnings.map((warning) =>
          formatMaterialisationWarning(warning, spoilerShielded),
        ),
        boxClass:
          "rounded border border-chrome-muted bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-text",
        titleClass: "font-semibold",
      };
    }
    return null;
  });
</script>

{#if isInitialLoading}
  <div
    class="flex items-center gap-2 rounded border border-chrome-border/70 bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-muted"
    role="status"
    data-testid="one-shot-preview-loading"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
    ></span>
    <span>Preparing vault import preview…</span>
  </div>
{/if}

{#if errorText}
  <div
    class="rounded border border-chrome-danger/50 bg-chrome-danger/10 px-3 py-2 text-helper text-chrome-danger"
    role="alert"
    data-testid="one-shot-preview-error"
  >
    {errorText}
  </div>
{/if}

{#if readyPlan}
  <div class="flex flex-col gap-2.5" aria-busy={ariaBusy}>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span
        class="inline-flex items-center gap-1.5 rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 font-mono text-helper text-chrome-text"
        data-testid="one-shot-adventure-label"
      >
        <span aria-hidden="true" class="icon-[lucide--tag] h-3.5 w-3.5"></span>
        {readyPlan.adventureLabel}
      </span>
      {#if isUpdating}
        <span
          class="inline-flex items-center gap-1.5 text-helper text-chrome-muted"
          role="status"
          data-testid="one-shot-preview-updating"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
          ></span>
          Updating preview…
        </span>
      {/if}
    </div>

    <dl
      class="grid grid-cols-2 gap-2 rounded border border-chrome-border/70 bg-chrome-bg/40 p-3 sm:grid-cols-4"
      data-testid="one-shot-preview-summary"
    >
      {#each countItems as item (item.label)}
        <div class="flex flex-col">
          <dt class="text-helper text-chrome-muted">{item.label}</dt>
          <dd class="text-sm font-bold text-chrome-text">{item.value}</dd>
        </div>
      {/each}
    </dl>
  </div>
{/if}

{#if noticeBox}
  <div
    class={noticeBox.boxClass}
    role={noticeBox.role}
    data-testid={noticeBox.testId}
  >
    <p class={noticeBox.titleClass}>{noticeBox.title}</p>
    <ul class="mt-1 list-disc pl-4">
      {#each noticeBox.items as message, idx (`${idx}-${message}`)}
        <li>{message}</li>
      {/each}
    </ul>
  </div>
{/if}
