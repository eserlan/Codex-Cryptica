<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

  let {
    isVertical = false,
    btnAccent,
  }: {
    isVertical?: boolean;
    btnAccent: string;
  } = $props();

  interface ControlConfig {
    testId?: string;
    buttonClass: string;
    iconClass: string;
    label: string;
    ariaLabel: string;
    title: string;
    disabled?: boolean;
    ariaBusy?: boolean;
    onclick?: () => void;
  }

  const mirror = $derived(vault.folderMirror);
  const mirrorState = $derived(mirror?.state ?? "saved_in_browser");
  const layoutClass = $derived(
    isVertical
      ? "py-3 text-sm justify-center gap-2"
      : "px-3 md:px-4 py-1.5 text-micro md:text-xs gap-2",
  );

  function handleGrantAccess() {
    if (mirror?.autoMirrorEnabled && vault.activeVaultId) {
      void mirror.grantAccess(vault.activeVaultId);
    } else {
      void vault.saveToFolder();
    }
  }

  function openMirrorSettings() {
    modalUIStore.openSettings("vault", "local-folder-mirror");
  }

  function buildConflictTitle(): string {
    const count =
      (mirror?.conflicts.length ?? 0) + (mirror?.errors.length ?? 0);
    const noun = count === 1 ? "file needs" : "files need";
    return `Folder mirroring paused (${count} ${noun} attention) — open Local Folder Mirror settings.`;
  }

  function getSaveTitle(hasHandle: boolean, isDirty: boolean): string {
    if (!hasHandle) {
      return "No folder linked — select a local folder to enable saving.";
    }
    return isDirty
      ? "Save to folder — writes all changes from the internal archive to your linked folder."
      : "Up to date with local folder.";
  }

  function getSaveIcon(
    isSaving: boolean,
    hasHandle: boolean,
    isDirty: boolean,
  ): string {
    if (isSaving) return "icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin";
    return isDirty || !hasHandle
      ? "icon-[lucide--upload-cloud] w-3.5 h-3.5"
      : "icon-[lucide--cloud-check] w-3.5 h-3.5";
  }

  function buildSaveConfig(): ControlConfig {
    const isSaving = vault.status === "saving";
    const isSynced = vault.hasFolderHandle && !vault.isDirty;
    const opacityClass = isSaving
      ? "opacity-75 cursor-wait"
      : isSynced
        ? "opacity-50"
        : "";
    return {
      buttonClass: `${btnAccent} ${opacityClass}`,
      iconClass: getSaveIcon(isSaving, vault.hasFolderHandle, vault.isDirty),
      label: isSaving ? "SAVING..." : isVertical ? "SAVE TO FOLDER" : "SAVE",
      ariaLabel: "SAVE TO FOLDER",
      title: getSaveTitle(vault.hasFolderHandle, vault.isDirty),
      disabled: isSaving || isSynced,
      ariaBusy: isSaving,
      onclick: () => void vault.saveToFolder(),
    };
  }

  function buildMirrorStatusControl(
    state: string,
    vaultStatus: string,
  ): ControlConfig | null {
    if (state === "permission_required" || vaultStatus === "needs-permission") {
      return {
        testId: "grant-access-button",
        buttonClass:
          "rounded font-bold tracking-widest transition whitespace-nowrap flex items-center border border-chrome-text/60 bg-chrome-surface text-chrome-text hover:border-chrome-accent",
        iconClass: "icon-[lucide--lock] w-3.5 h-3.5",
        label: "GRANT ACCESS",
        ariaLabel: "GRANT ACCESS",
        title: "Grant browser permission to access your linked local folder.",
        onclick: handleGrantAccess,
      };
    }

    const PRESETS: Record<string, ControlConfig> = {
      conflict_or_error: {
        testId: "mirror-conflict-button",
        buttonClass:
          "rounded font-bold tracking-widest transition whitespace-nowrap flex items-center border border-chrome-text/60 bg-chrome-danger/15 text-chrome-text hover:bg-chrome-danger/25",
        iconClass: "icon-[lucide--alert-triangle] w-3.5 h-3.5",
        label: "MIRROR PAUSED",
        ariaLabel: "MIRROR PAUSED",
        title: buildConflictTitle(),
        onclick: openMirrorSettings,
      },
      pending: {
        testId: "mirror-pending-indicator",
        buttonClass:
          "rounded font-semibold tracking-wider transition whitespace-nowrap flex items-center border border-chrome-border bg-chrome-surface text-chrome-text cursor-wait opacity-85",
        iconClass: "icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin",
        label: "MIRRORING…",
        ariaLabel: "MIRRORING",
        title: `${mirror?.pendingCount ?? 0} pending disk writes to linked folder.`,
        ariaBusy: true,
        onclick: openMirrorSettings,
      },
      up_to_date: {
        testId: "mirror-up-to-date-indicator",
        buttonClass:
          "rounded font-semibold tracking-wider transition whitespace-nowrap flex items-center border border-chrome-border bg-chrome-surface text-chrome-accent hover:border-chrome-accent",
        iconClass: "icon-[lucide--folder-check] w-3.5 h-3.5",
        label: "UP TO DATE",
        ariaLabel: "UP TO DATE",
        title: `Linked folder is up to date (${mirror?.folderName ?? "local folder"}).`,
        onclick: openMirrorSettings,
      },
    };
    return PRESETS[state] ?? null;
  }

  const control = $derived.by<ControlConfig>(() => {
    const statusPreset = buildMirrorStatusControl(
      mirrorState,
      vault.status as string,
    );
    if (statusPreset) return statusPreset;

    if ((vault.status as string) === "saved") {
      return {
        testId: "saved-indicator-button",
        buttonClass:
          "rounded font-bold tracking-widest transition whitespace-nowrap flex items-center border border-chrome-accent/60 bg-chrome-accent/10 text-chrome-text cursor-default",
        iconClass: "icon-[lucide--check-circle] w-3.5 h-3.5",
        label: "SAVED",
        ariaLabel: "SAVED",
        title: "Changes successfully saved to folder.",
        disabled: true,
      };
    }

    return buildSaveConfig();
  });
</script>

<button
  class="{layoutClass} {control.buttonClass}"
  onclick={control.onclick}
  title={control.title}
  aria-label={control.ariaLabel}
  aria-busy={control.ariaBusy}
  disabled={control.disabled}
  data-testid={control.testId}
>
  <span class={control.iconClass} aria-hidden="true"></span>
  {control.label}
</button>
