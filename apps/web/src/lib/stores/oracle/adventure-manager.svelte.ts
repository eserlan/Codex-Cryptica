import { AdventureState } from "./adventure-state.svelte";
import { AdventureRuntime } from "./adventure-runtime";
import {
  resolveAdventureDependencies,
  type AdventureManagerDependencies,
} from "./adventure-dependencies";
import { AdventureOpening } from "./adventure-opening";
import { AdventureLifecycle } from "./adventure-lifecycle";
import { AdventureActions } from "./adventure-actions";
import { AdventureRolls } from "./adventure-rolls";
import { AdventureEsser } from "./adventure-esser";
import { AdventureRewind } from "./adventure-rewind.svelte";
import { AdventureTools } from "./adventure-tools";
import type { AdventureScenarios } from "./adventure-scenarios";
import type { AdventureArtworkSession } from "#lib/services/adventure/artwork/adventure-artwork-session.js";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
export type { AdventureManagerDependencies } from "./adventure-dependencies";
export { hasCommittedOpening } from "./adventure-session";

/** Compatibility facade: one reactive state, composed focused workflows. */
export class AdventureManager extends AdventureState {
  private readonly runtime: AdventureRuntime;
  private readonly opening: AdventureOpening;
  private readonly lifecycle: AdventureLifecycle;
  private readonly actions: AdventureActions;
  private readonly rolls: AdventureRolls;
  private readonly esser: AdventureEsser;
  private readonly rewind: AdventureRewind;
  private readonly tools: AdventureTools;
  private readonly scenarios: AdventureScenarios;

  constructor(dependencies: AdventureManagerDependencies = {}) {
    super();
    this.runtime = new AdventureRuntime(
      this,
      resolveAdventureDependencies(dependencies),
    );
    this.opening = new AdventureOpening(this.runtime);
    this.rolls = new AdventureRolls(this.runtime);
    this.esser = new AdventureEsser(this.runtime, this.rolls);
    this.rewind = new AdventureRewind(this.runtime);
    this.runtime.onTurnSaved = (previous, saved) =>
      this.rewind.onTurnSaved(previous, saved);
    this.esser.onEntryApplied = (entry, appliedDelta) =>
      this.rewind.recordEsserDelta(entry, appliedDelta);
    this.rolls.onRollResolved = () => this.esser.settlePending();
    this.lifecycle = new AdventureLifecycle(this.runtime, () =>
      this.resolveRoll(),
    );
    this.actions = new AdventureActions(this.runtime);
    this.tools = new AdventureTools(this.runtime);
    this.scenarios = this.runtime.scenarios;
  }

  setWorldEntryRumourGenerator(
    generator: Parameters<AdventureRuntime["background"]["setGenerator"]>[0],
  ): void {
    this.runtime.background.setGenerator(generator);
  }

  start(
    ...args: Parameters<AdventureOpening["start"]>
  ): ReturnType<AdventureOpening["start"]> {
    return this.opening.start(...args);
  }

  retryOpening(signal?: AbortSignal): Promise<void> {
    return this.opening.retryOpening(signal);
  }

  async open(
    ...args: Parameters<AdventureLifecycle["open"]>
  ): ReturnType<AdventureLifecycle["open"]> {
    await this.lifecycle.open(...args);
    await this.rewind.refresh();
    // Finishes any Strike change a closed tab left pending; settled ones never repeat.
    await this.esser.settlePending();
  }

  retryPackageCheck(
    ...args: Parameters<AdventureLifecycle["retryPackageCheck"]>
  ): ReturnType<AdventureLifecycle["retryPackageCheck"]> {
    return this.lifecycle.retryPackageCheck(...args);
  }

  async tryTakeControl(
    ...args: Parameters<AdventureLifecycle["tryTakeControl"]>
  ): ReturnType<AdventureLifecycle["tryTakeControl"]> {
    const took = await this.lifecycle.tryTakeControl(...args);
    // Changes waiting from a read-only open can now be written.
    if (took) {
      await this.rewind.refresh();
      await this.esser.settlePending();
    }
    return took;
  }

  openActive(
    ...args: Parameters<AdventureLifecycle["openActive"]>
  ): ReturnType<AdventureLifecycle["openActive"]> {
    return this.lifecycle.openActive(...args);
  }

  async switchTo(
    ...args: Parameters<AdventureLifecycle["switchTo"]>
  ): ReturnType<AdventureLifecycle["switchTo"]> {
    const changing =
      this.session?.vaultId !== args[0] || this.session?.id !== args[1];
    if (changing) this.rewind.clearLocalState();
    await this.lifecycle.switchTo(...args);
    await this.rewind.refresh();
  }

  async end(
    ...args: Parameters<AdventureLifecycle["end"]>
  ): ReturnType<AdventureLifecycle["end"]> {
    await this.lifecycle.end(...args);
    this.rewind.clearLocalState();
  }

  async close(
    ...args: Parameters<AdventureLifecycle["close"]>
  ): ReturnType<AdventureLifecycle["close"]> {
    try {
      await this.lifecycle.close(...args);
    } finally {
      this.rewind.clearLocalState();
    }
  }

  async forceEnd(
    ...args: Parameters<AdventureLifecycle["forceEnd"]>
  ): ReturnType<AdventureLifecycle["forceEnd"]> {
    await this.lifecycle.forceEnd(...args);
    this.rewind.clearLocalState();
  }

  resumeArchived(
    ...args: Parameters<AdventureLifecycle["resumeArchived"]>
  ): ReturnType<AdventureLifecycle["resumeArchived"]> {
    return this.lifecycle.resumeArchived(...args);
  }

  destroy(
    ...args: Parameters<AdventureLifecycle["destroy"]>
  ): ReturnType<AdventureLifecycle["destroy"]> {
    this.rewind.clearLocalState();
    if (!args[0]) {
      this.runtime.dispose();
    }
    return this.lifecycle.destroy(...args);
  }

  get canRewindLatestTurn(): boolean {
    return this.rewind.canRewindLatestTurn;
  }

  get rewinding(): boolean {
    return this.rewind.rewinding;
  }

  undoLatestTurn(): Promise<boolean> {
    return this.rewind.restore(null);
  }

  async editAndRerunLatestTurn(editedAction: string): Promise<boolean> {
    const trimmed = editedAction.trim();
    if (!trimmed) return false;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.phase = "offline";
      return false;
    }
    const restored = await this.rewind.restore(trimmed);
    if (!restored) return false;
    await this.submitAction(trimmed, true);
    return true;
  }

  async regenerateLatestTurn(): Promise<boolean> {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.phase = "offline";
      return false;
    }
    const restored = await this.rewind.restore(null);
    if (!restored) return false;
    const action = this.draft;
    if (!action.trim()) return false;
    await this.submitAction(action, true);
    return true;
  }

  submitAction(
    ...args: Parameters<AdventureActions["submitAction"]>
  ): ReturnType<AdventureActions["submitAction"]> {
    return this.actions.submitAction(...args);
  }

  submitSuggestedAction(
    ...args: Parameters<AdventureActions["submitSuggestedAction"]>
  ): ReturnType<AdventureActions["submitSuggestedAction"]> {
    return this.actions.submitSuggestedAction(...args);
  }

  setComposerMode(
    ...args: Parameters<AdventureActions["setComposerMode"]>
  ): ReturnType<AdventureActions["setComposerMode"]> {
    return this.actions.setComposerMode(...args);
  }

  submitOocQuestion(
    ...args: Parameters<AdventureActions["submitOocQuestion"]>
  ): ReturnType<AdventureActions["submitOocQuestion"]> {
    return this.actions.submitOocQuestion(...args);
  }

  retryOocQuestion(
    ...args: Parameters<AdventureActions["retryOocQuestion"]>
  ): ReturnType<AdventureActions["retryOocQuestion"]> {
    return this.actions.retryOocQuestion(...args);
  }

  recordRollOutcome(
    ...args: Parameters<AdventureRolls["recordRollOutcome"]>
  ): ReturnType<AdventureRolls["recordRollOutcome"]> {
    return this.rolls.recordRollOutcome(...args);
  }

  rollCodexDice(
    ...args: Parameters<AdventureRolls["rollCodexDice"]>
  ): ReturnType<AdventureRolls["rollCodexDice"]> {
    return this.rolls.rollCodexDice(...args);
  }

  /** True when the vault plays ESSER, so checks and Strikes are native. */
  get esserActive(): boolean {
    return this.esser.active;
  }

  rollEsserCheck(): Promise<void> {
    return this.esser.rollCheck();
  }

  confirmEsserStrike(entryId: string): Promise<void> {
    return this.esser.confirm(entryId);
  }

  dismissEsserStrike(entryId: string): Promise<void> {
    return this.esser.dismiss(entryId);
  }

  takeEsserRest(): Promise<void> {
    return this.esser.rest();
  }

  resolveRoll(
    ...args: Parameters<AdventureRolls["resolveRoll"]>
  ): ReturnType<AdventureRolls["resolveRoll"]> {
    return this.rolls.resolveRoll(...args);
  }

  cancel(
    ...args: Parameters<AdventureRolls["cancel"]>
  ): ReturnType<AdventureRolls["cancel"]> {
    return this.rolls.cancel(...args);
  }

  dismissRoll(
    ...args: Parameters<AdventureRolls["dismissRoll"]>
  ): ReturnType<AdventureRolls["dismissRoll"]> {
    return this.rolls.dismissRoll(...args);
  }

  submitCorrection(
    ...args: Parameters<AdventureTools["submitCorrection"]>
  ): ReturnType<AdventureTools["submitCorrection"]> {
    return this.tools.submitCorrection(...args);
  }

  addDicePreset(
    ...args: Parameters<AdventureTools["addDicePreset"]>
  ): ReturnType<AdventureTools["addDicePreset"]> {
    return this.tools.addDicePreset(...args);
  }

  removeDicePreset(
    ...args: Parameters<AdventureTools["removeDicePreset"]>
  ): ReturnType<AdventureTools["removeDicePreset"]> {
    return this.tools.removeDicePreset(...args);
  }

  addResourceCounter(
    ...args: Parameters<AdventureTools["addResourceCounter"]>
  ): ReturnType<AdventureTools["addResourceCounter"]> {
    return this.tools.addResourceCounter(...args);
  }

  adjustResourceCounter(
    ...args: Parameters<AdventureTools["adjustResourceCounter"]>
  ): ReturnType<AdventureTools["adjustResourceCounter"]> {
    return this.tools.adjustResourceCounter(...args);
  }

  removeResourceCounter(
    ...args: Parameters<AdventureTools["removeResourceCounter"]>
  ): ReturnType<AdventureTools["removeResourceCounter"]> {
    return this.tools.removeResourceCounter(...args);
  }

  addScenario(...args: Parameters<AdventureScenarios["add"]>) {
    return this.scenarios.add(...args);
  }

  focusScenario(...args: Parameters<AdventureScenarios["focus"]>) {
    return this.scenarios.focus(...args);
  }

  setScenarioStatus(...args: Parameters<AdventureScenarios["status"]>) {
    return this.scenarios.status(...args);
  }

  advanceWorldTime(...args: Parameters<AdventureScenarios["advanceTime"]>) {
    return this.scenarios.advanceTime(...args);
  }

  recordScenarioTheory(
    ...args: Parameters<AdventureScenarios["recordTheory"]>
  ) {
    return this.scenarios.recordTheory(...args);
  }

  linkPlaceRecord(...args: Parameters<AdventureScenarios["linkPlaceRecord"]>) {
    return this.scenarios.linkPlaceRecord(...args);
  }

  linkPersonRecord(
    ...args: Parameters<AdventureScenarios["linkPersonRecord"]>
  ) {
    return this.scenarios.linkPersonRecord(...args);
  }

  dismissDiscoveries(
    ...args: Parameters<AdventureScenarios["dismissDiscoveries"]>
  ) {
    return this.scenarios.dismissDiscoveries(...args);
  }

  acknowledgeCompletion(
    ...args: Parameters<AdventureScenarios["acknowledgeCompletion"]>
  ) {
    return this.scenarios.acknowledgeCompletion(...args);
  }

  launchContinuation(
    ...args: Parameters<AdventureScenarios["launchContinuation"]>
  ) {
    return this.scenarios.launchContinuation(...args);
  }

  /** The session's pinned package, or null without one or when it cannot load. Read-only. */
  async loadSourcePackage(): Promise<AdventureJsonV1 | null> {
    const session = this.session;
    if (!session?.sourcePackage) return null;
    try {
      return await this.runtime.deps.packages.load(session);
    } catch {
      return null;
    }
  }

  mutateLocalArtwork(...args: Parameters<AdventureArtworkSession["mutate"]>) {
    return this.runtime.artwork.mutate(...args);
  }
}

export const adventureManager = new AdventureManager();
