<script lang="ts">
  import AdventureFocusControls from "./AdventureFocusControls.svelte";
  import AdventureFocusFullscreenButton from "./AdventureFocusFullscreenButton.svelte";
  import AdventureFocusHeader from "./AdventureFocusHeader.svelte";
  import AdventureFocusTools from "./AdventureFocusTools.svelte";
  import { containTab } from "./adventure-phone-surface";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import type { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
  import type { ProvisionalFact } from "@codex/adventure-engine";
  import { AdventureFocusCompletion } from "./adventure-focus-completion.svelte.js";
  import AdventureManagementMenu from "./AdventureManagementMenu.svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { resolveVaultStructuredCharacter } from "#lib/components/solo/solo-character-sheet-adapter.js";
  import { AdventureFocusArtwork } from "./adventure-focus-artwork.svelte.js";
  import AdventureFocusStory from "./AdventureFocusStory.svelte";
  import AdventureFocusScene from "./AdventureFocusScene.svelte";
  import AdventureComposer from "./AdventureComposer.svelte";
  import AdventurePlayShell from "./AdventurePlayShell.svelte";
  import { AdventurePlayLayout } from "./adventure-play-layout.svelte.js";
  import { AdventureFocusToolsState } from "./adventure-focus-tools.svelte.js";

  let {
    manager,
    existingTitles,
    onAddProvisionalFact,
    onAddAllProvisionalFacts,
    repository,
    vaultId,
    onResume,
    onResumeArchived,
    onOpenPromoteToVault,
    onReturnToSolo,
    returningToSolo = false,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    repository: AdventureSessionRepository;
    vaultId: string;
    onResume: (sessionId: string) => Promise<void>;
    onResumeArchived: (sessionId: string) => Promise<void>;
    onOpenPromoteToVault?: () => void;
    onReturnToSolo?: () => void | Promise<void>;
    returningToSolo?: boolean;
  } = $props();

  const tools = new AdventureFocusToolsState(() => repository);
  const completion = new AdventureFocusCompletion(
    () => manager,
    () => viewport.focusComposer(),
  );
  const pendingCompletion = $derived(completion.pending);
  const adventureTitle = $derived(manager.session?.title ?? "Adventure");
  const structuredCharacter = $derived(
    resolveVaultStructuredCharacter(manager.session, vault),
  );
  const artwork = new AdventureFocusArtwork(() => ({
    session: manager.session,
    readOnly: manager.readOnly,
    activeVaultId: vault.activeVaultId,
    entities: vault.entities,
    theme: themeStore.worldThemeId,
  }));
  let journalOpen = $state(false);
  let sceneDetailsOpen = $state(false);
  const urgentHeaderState = $derived(
    manager.readOnly ||
      manager.phase === "error" ||
      manager.phase === "offline" ||
      manager.phase === "package-unavailable" ||
      Boolean(manager.errorMessage) ||
      Boolean(manager.oocErrorMessage),
  );
  const visibleEventVersion = $derived(
    [
      manager.transcript?.turns.length ?? 0,
      manager.phase,
      manager.session?.pendingRoll?.id ?? "",
      manager.streamedNarration?.length ?? 0,
      (manager.oocExchanges ?? manager.session?.oocExchanges ?? [])
        .map((item) => `${item.id}:${item.status}`)
        .join(","),
      manager.oocGenerating ? "1" : "0",
    ].join(":"),
  );
  const layout: AdventurePlayLayout = new AdventurePlayLayout(() => ({
    sessionId: manager.session?.id ?? null,
    contentVersion: visibleEventVersion,
    hasStory: Boolean(manager.session && manager.recap),
    headerForceVisible: urgentHeaderState || tools.open || journalOpen,
    headerPaused: sceneDetailsOpen,
    hasOpenOverlay: () =>
      viewport.hasNestedModal() ||
      Boolean(focusElement?.querySelector('[role="menu"]')),
  }));
  const { viewport, header: headerScroll } = layout;
  const phone = $derived(viewport.phone);
  const focusElement = $derived(viewport.element);

  function handleSurfaceKeydown(event: KeyboardEvent): void {
    if (
      pendingCompletion &&
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !completion.busy &&
      !tools.open &&
      !viewport.hasNestedModal()
    ) {
      event.preventDefault();
      event.stopPropagation();
      void completion.continueExploring(pendingCompletion.eventId);
      return;
    }
    if (phone && focusElement) containTab(event, focusElement);
  }
</script>

<svelte:document bind:fullscreenElement={viewport.fullscreenElement} />
<svelte:window
  onkeydown={(event) =>
    tools.handleKeydown(event, () => viewport.hasNestedModal())}
/>

{#snippet adventureControls(inToolsSheet: boolean)}
  <AdventureFocusControls
    {manager}
    {existingTitles}
    {onAddProvisionalFact}
    {onAddAllProvisionalFacts}
    {inToolsSheet}
    {focusElement}
    {structuredCharacter}
  />
{/snippet}

{#snippet fullscreenControl(inToolsSheet: boolean)}
  <AdventureFocusFullscreenButton
    {inToolsSheet}
    active={viewport.isFullscreen}
    busy={viewport.fullscreenTransitioning}
    onToggle={viewport.toggleFullscreen}
  />
{/snippet}

{#snippet management(inToolsSheet: boolean)}
  <AdventureManagementMenu
    variant={inToolsSheet ? "inline" : "menu"}
    {manager}
    {repository}
    {vaultId}
    listEntries={tools.list}
    onSwitch={onResume}
    onAction={inToolsSheet ? tools.close : tools.invalidate}
  />
{/snippet}

{#snippet header()}
  <AdventureFocusHeader
    {manager}
    {existingTitles}
    {onAddProvisionalFact}
    {onAddAllProvisionalFacts}
    {focusElement}
    {phone}
    {adventureTitle}
    toolsOpen={tools.open}
    bind:toolsButton={tools.button}
    onToggleTools={tools.toggle}
    controls={adventureControls}
    {fullscreenControl}
    {management}
    collapsed={headerScroll.collapsed}
    animating={headerScroll.animating}
    collapseHeightStyle={headerScroll.heightStyle}
    bind:collapseWrapElement={headerScroll.collapseWrapElement}
    bind:headerElement={headerScroll.headerElement}
    onHeaderFocusIn={headerScroll.handleHeaderFocusIn}
    onJournalOpenChange={(open) => (journalOpen = open)}
    {onReturnToSolo}
    {returningToSolo}
    {structuredCharacter}
  />

  <AdventureFocusScene
    {manager}
    {artwork}
    sceneDetailsMaxHeightPx={viewport.sceneDetailsMaxHeightPx}
    onDetailsToggle={(open) => (sceneDetailsOpen = open)}
  />
{/snippet}

{#snippet sidebar()}
  <AdventureFocusScene {manager} {artwork} variant="panel" />
{/snippet}

{#snippet story()}
  <AdventureFocusStory
    {manager}
    {completion}
    getScrollContainer={() => layout.story.element}
    onPromoteToVault={onOpenPromoteToVault}
  />
{/snippet}

<!-- The composer stays outside the story scroll, visible above the keyboard
     and mobile safe area. Never remount it across generation/roll phases. -->
{#snippet composer()}
  <AdventureComposer
    {manager}
    {phone}
    keyboardOpen={viewport.keyboard.keyboardOpen}
    suggestionChips={!phone}
    overlayHost={focusElement}
  />
{/snippet}

<!-- The tools stay a bottom sheet anchored to the surface's bounds, correct
     however wide its host is. -->
{#snippet overlays()}
  {#if tools.open}
    <AdventureFocusTools
      {manager}
      {repository}
      {vaultId}
      {onResume}
      {onResumeArchived}
      listAdventureSessions={tools.list}
      {phone}
      {adventureTitle}
      {artwork}
      bind:toolsCloseButton={tools.closeButton}
      onClose={tools.close}
      controls={adventureControls}
      {fullscreenControl}
      {management}
    />
  {/if}
{/snippet}

<AdventurePlayShell
  spoilerShield="gm"
  labelledBy="adventure-heading"
  {layout}
  {header}
  {sidebar}
  {story}
  {composer}
  {overlays}
  onkeydown={handleSurfaceKeydown}
/>
