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
  <tr
    class="border-b border-theme-border/40 align-top"
    data-testid="config-row-{setting.name}"
  >
    <th scope="row" class="px-2 py-3 text-left font-normal">
      <span class="font-bold break-all">{setting.name}</span>
      <span class="mt-1 block font-sans text-xs">{setting.description}</span>
      <span class="mt-1 block text-xs">
        Default: {display(setting.default)}{setting.type === "integer"
          ? ` (${setting.min}–${setting.max})`
          : setting.type === "nameList"
            ? ` (up to ${setting.maxItems} names, ${setting.maxLength} chars each)`
            : ""}
      </span>
    </th>
    {#each environments as env (env.id)}
      {@const override = overrideOf(env.id, setting)}
      <td class="px-2 py-2">
        <RuntimeConfigControl
          {setting}
          label="{setting.name} in {env.label}"
          value={override ?? setting.default}
          overridden={override !== undefined}
          disabled={saving || loading}
          onsave={(value) => void save(env, setting, value)}
        />
      </td>
    {/each}
  </tr>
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
      <div class="mt-4 overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <caption class="pb-1 text-left font-bold">{section.title}</caption>
          <thead>
            <tr class="border-b border-theme-border">
              <th scope="col" class="px-2 py-1">Name</th>
              {#each environments as env (env.id)}
                <th scope="col" class="px-2 py-1">{env.label}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each config.settings.filter((s) => s.kind === section.kind) as setting (setting.name)}
              {@render settingRow(setting)}
            {/each}
          </tbody>
        </table>
      </div>
    {/each}
  {/if}
</div>
