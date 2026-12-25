<script lang="ts">
  /**
   * Runtime flags and variables for staging and production
   * (docs/plans/admin-runtime-config.mini-spec.md). Changes save straight away.
   */
  import { onMount } from "svelte";
  import RuntimeConfigControl from "./RuntimeConfigControl.svelte";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type { RuntimeConfigService } from "#lib/services/admin/runtime-config.js";
  import type {
    RuntimeConfigEnvironment,
    RuntimeConfigKind,
    RuntimeConfigResponse,
    RuntimeConfigSetting,
    RuntimeConfigValue,
  } from "schema";

  let {
    service,
    token,
    onbusychange,
  }: {
    service: RuntimeConfigService;
    token: string;
    onbusychange?: (busy: boolean) => void;
  } = $props();

  const idPrefix = $props.id();
  const environments: { id: RuntimeConfigEnvironment; label: string }[] = [
    { id: "staging", label: "Staging" },
    { id: "prod", label: "Production" },
  ];
  const sections: { kind: RuntimeConfigKind; title: string }[] = [
    { kind: "flags", title: "Flags" },
    { kind: "variables", title: "Variables" },
  ];

  let config = $state<RuntimeConfigResponse | null>(null);
  let loading = $state(false);
  let saving = $state(false);
  let error = $state("");
  let notice = $state("");
  let loadController: AbortController | null = null;

  function messageOf(cause: unknown, fallback: string): string {
    return cause instanceof AdminConsoleError ? cause.message : fallback;
  }

  async function load(signal = loadController?.signal) {
    if (loading || saving) return;
    loading = true;
    error = "";
    notice = "";
    try {
      config = await service.load(token, signal);
    } catch (cause) {
      if (signal?.aborted) return;
      error = messageOf(cause, "Could not load the settings.");
    } finally {
      if (!signal?.aborted) loading = false;
    }
  }

  // Not an effect: load() reads the busy state, so an effect would reload on every save.
  onMount(() => {
    loadController = new AbortController();
    void load();
    return () => loadController?.abort();
  });

  function overrideOf(
    env: RuntimeConfigEnvironment,
    setting: RuntimeConfigSetting,
  ): RuntimeConfigValue | undefined {
    return config?.environments[env][setting.kind].overrides[setting.name];
  }

  function display(value: RuntimeConfigValue): string {
    if (typeof value === "boolean") return value ? "on" : "off";
    if (Array.isArray(value)) return value.length ? value.join(", ") : "none";
    return String(value);
  }

  function defaultLabel(setting: RuntimeConfigSetting): string {
    const base = display(setting.default);
    if (setting.type === "integer") {
      return `${base} (${setting.min}–${setting.max})`;
    }
    if (setting.type === "nameList") {
      return `${base} (up to ${setting.maxItems} names, ${setting.maxLength} chars each)`;
    }
    return base;
  }

  async function save(
    env: (typeof environments)[number],
    setting: RuntimeConfigSetting,
    value: RuntimeConfigValue | null,
  ) {
    if (!config || saving || loading) return;
    saving = true;
    onbusychange?.(true);
    error = "";
    notice = "";
    try {
      const { auditFailed, ...state } = await service.save(
        token,
        env.id,
        setting,
        $state.snapshot(config.environments[env.id][setting.kind]),
        value,
      );
      config.environments[env.id][setting.kind] = state;
      notice = `Saved. ${setting.name} is now ${display(value ?? setting.default)} in ${env.label}.${
        auditFailed ? " The audit log could not record it." : ""
      }`;
    } catch (cause) {
      error = messageOf(cause, "Could not save the setting.");
    } finally {
      saving = false;
      onbusychange?.(false);
    }
  }
</script>

{#snippet settingRow(setting: RuntimeConfigSetting)}
  <li
    class="rounded border border-theme-border bg-theme-surface p-3 md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-4 md:rounded-none md:border-x-0 md:border-t-0 md:border-b md:border-theme-border/40 md:bg-transparent md:px-2 md:py-3"
    data-testid="config-row-{setting.name}"
  >
    <div class="min-w-0">
      <div
        class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1"
      >
        <h3 class="font-bold break-words text-theme-text">
          {setting.name}
        </h3>
        <span
          class="inline-block rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-xs text-theme-text"
        >
          Default: {defaultLabel(setting)}
        </span>
      </div>
      <p class="mt-1.5 font-sans text-xs leading-relaxed text-theme-text">
        {setting.description}
      </p>
    </div>
    {#each environments as env (env.id)}
      {@const override = overrideOf(env.id, setting)}
      <div
        class="mt-3 flex min-w-0 flex-col gap-1.5 border-t border-theme-border/40 pt-2.5 md:mt-0 md:border-t-0 md:pt-0"
        data-testid="config-env-{setting.name}-{env.id}"
      >
        <span class="text-xs font-bold text-theme-text md:hidden">
          {env.label}
        </span>
        <RuntimeConfigControl
          {setting}
          label="{setting.name} in {env.label}"
          value={override ?? setting.default}
          overridden={override !== undefined}
          disabled={saving || loading}
          onsave={(value) => void save(env, setting, value)}
        />
      </div>
    {/each}
  </li>
{/snippet}

<div class="mt-3 font-body" data-testid="runtime-config">
  <div class="flex items-start justify-between gap-4">
    <p class="text-xs text-theme-text">
      Changes save straight away, in production too. They reach new page loads
      within about two minutes. Changes are logged when the audit store is
      available; if a save is not logged, this page says so.
    </p>
    <button
      type="button"
      class="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-theme-text text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-dashed"
      aria-label="Reload settings"
      title="Reload settings"
      disabled={loading || saving}
      onclick={() => void load()}
    >
      <span class="icon-[lucide--refresh-cw] h-4 w-4" aria-hidden="true"></span>
    </button>
  </div>
  {#if error}
    <p class="mt-2 font-bold text-theme-text" role="alert">{error}</p>
  {/if}
  <p class="mt-2 text-theme-text" role="status">
    {loading ? "Loading…" : saving ? "Saving…" : notice}
  </p>
  {#if config}
    {#each sections as section (section.kind)}
      <section class="mt-6" aria-labelledby="{idPrefix}-{section.kind}">
        <h2
          id="{idPrefix}-{section.kind}"
          class="pb-2 text-base font-bold text-theme-text"
        >
          {section.title}
        </h2>
        <div
          class="hidden border-b border-theme-border px-2 py-1.5 text-xs font-bold text-theme-text md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-4"
        >
          <span>Setting</span>
          {#each environments as env (env.id)}
            <span>{env.label}</span>
          {/each}
        </div>
        <ul class="flex flex-col gap-3 md:gap-0">
          {#each config.settings.filter((s) => s.kind === section.kind) as setting (setting.name)}
            {@render settingRow(setting)}
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>
