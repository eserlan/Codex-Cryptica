<script lang="ts">
  import {
    buildLabelEvidence,
    buildLabelAIInput,
    evidenceFingerprint,
    localLabelSuggestions,
    mergeLabelSuggestions,
    type LabelSuggestion,
  } from "@codex/vault-engine";
  import {
    classifyVisualLabelSuggestions,
    visualLabelIdentity,
  } from "#lib/services/label-visual-classification.js";
  import LabelProposalList from "./LabelProposalList.svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { labelSuggestionService } from "#lib/services/label-suggestions.js";

  let { entityId, enabled = true }: { entityId: string; enabled?: boolean } =
    $props();

  let dismissalRevision = $state(0);
  let aiResult = $state<{ key: string; proposals: LabelSuggestion[] } | null>(
    null,
  );
  let pending = $state(false);
  let saving = $state(false);
  let feedback = $state<{ key: string; text: string; quiet?: boolean } | null>(
    null,
  );
  let request: AbortController | null = null;

  const snapshot = $derived.by(() => {
    if (!enabled) return null;
    const entity = vault.entities[entityId];
    const vaultId = vault.activeVaultId;
    if (
      !vaultId ||
      !entity ||
      vault.isGuest ||
      ("contentLoaded" in entity && entity.contentLoaded === false)
    )
      return null;
    const evidence = buildLabelEvidence(entity);
    const revision = evidenceFingerprint(evidence);
    const canUseAI =
      !discoveryPolicyStore.aiDisabled &&
      !!buildLabelAIInput(entity, [], vault.defaultVisibility);
    return {
      entity,
      vaultId,
      evidence,
      revision,
      canUseAI,
      key: JSON.stringify([
        vaultId,
        entityId,
        revision,
        canUseAI,
        vault.defaultVisibility,
      ]),
    };
  });

  const dismissed = $derived.by(() => {
    // The service's persistence is deliberately non-reactive.
    void dismissalRevision;
    const current = snapshot;
    return current
      ? labelSuggestionService.dismissed(current.vaultId, entityId)
      : [];
  });

  const suggestions = $derived.by(() => {
    const current = snapshot;
    if (!current) return [];
    const applied = current.entity.labels ?? [];
    const local = localLabelSuggestions(current.evidence, vault.labelIndex, [
      ...applied,
      ...dismissed,
    ]);
    const ai =
      current.canUseAI && aiResult?.key === current.key
        ? aiResult.proposals
        : [];
    const classified = classifyVisualLabelSuggestions(
      current.entity,
      vault.labelIndex,
    );
    return mergeLabelSuggestions(
      [...local, ...classified],
      ai,
      applied,
      dismissed,
      {
        vocabulary: vault.labelIndex,
        identity: visualLabelIdentity(current.entity.type),
      },
    );
  });

  // Abort on entity/vault switch, evidence change, or disabled AI; do not send
  // a request automatically. Cleanup also runs if the editor is unmounted.
  const snapshotKey = $derived(snapshot?.key);
  $effect(() => {
    void snapshotKey;
    return () => {
      request?.abort();
      request = null;
      pending = false;
    };
  });

  function setFeedback(key: string, text: string) {
    if (snapshot?.key === key) feedback = { key, text };
  }

  function requestIsCurrent(controller: AbortController, key: string) {
    return !controller.signal.aborted && snapshot?.key === key;
  }

  function finishRequest(controller: AbortController) {
    if (request === controller) {
      request = null;
      pending = false;
    }
  }

  function getAIRequest() {
    const current = snapshot;
    if (!current?.canUseAI || pending || saving) return;
    const input = buildLabelAIInput(
      current.entity,
      Object.values(vault.entities),
      vault.defaultVisibility,
    );
    return input ? { current, input } : null;
  }

  async function requestAI() {
    const prepared = getAIRequest();
    if (!prepared) return;
    const { current, input } = prepared;
    const controller = new AbortController();
    request = controller;
    pending = true;
    feedback = null;
    try {
      const proposals = await labelSuggestionService.suggest(
        current.vaultId,
        entityId,
        input,
        controller.signal,
      );
      if (!requestIsCurrent(controller, current.key)) return;
      aiResult = { key: current.key, proposals };
      setFeedback(
        current.key,
        proposals.length
          ? "AI suggestions ready for review."
          : "No additional labels found.",
      );
    } catch {
      if (requestIsCurrent(controller, current.key)) {
        setFeedback(
          current.key,
          "AI suggestions unavailable. You can still use local suggestions or add labels manually.",
        );
      }
    } finally {
      finishRequest(controller);
    }
  }

  function dismiss(labels: string[]) {
    const current = snapshot;
    if (!current || saving) return;
    labelSuggestionService.dismiss(current.vaultId, entityId, labels);
    dismissalRevision += 1;
    // Announced to screen readers only: the vanished chips already show it.
    feedback = {
      key: current.key,
      text: "Suggestions dismissed.",
      quiet: true,
    };
  }

  function labelsToAccept(labels: string[], latest: string[]): string[] {
    const available = new Set(suggestions.map((proposal) => proposal.label));
    const applied = new Set(latest.map((label) => label.trim().toLowerCase()));
    return labels.filter(
      (label) => available.has(label) && !applied.has(label),
    );
  }

  async function accept(labels: string[], key: string) {
    if (snapshot?.key !== key || saving) return;
    // Read the authoritative labels at click time, never those captured by an
    // earlier AI request. A single existing update preserves other edits.
    const latestLabels = vault.entities[entityId]?.labels ?? [];
    const accepted = labelsToAccept(labels, latestLabels);
    if (!accepted.length) return;
    saving = true;
    try {
      const success = await vault.updateEntity(entityId, {
        labels: [...latestLabels, ...accepted],
      });
      setFeedback(
        key,
        success ? "Labels added." : "Could not add labels. Try again.",
      );
    } catch {
      setFeedback(
        key,
        "Could not save labels. Check your vault and try again.",
      );
    } finally {
      saving = false;
    }
  }

  const summaryClass =
    "touch-target min-h-7 pointer-coarse:min-h-11 cursor-pointer py-1 text-xs font-semibold text-theme-text focus-visible:outline-2 focus-visible:outline-theme-primary";
  const buttonClass =
    "touch-target min-h-7 min-w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded px-2 py-1 text-xs text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary disabled:opacity-50";
</script>

{#if snapshot}
  <div
    class="min-w-0 space-y-1.5 text-xs text-theme-text"
    data-testid="entity-label-suggestions"
  >
    {#if suggestions.length}
      <details data-testid="local-label-suggestions">
        <summary class={summaryClass}>
          Suggested labels ({suggestions.length})
        </summary>
        <div class="space-y-1.5">
          <LabelProposalList
            {suggestions}
            {saving}
            onAccept={(labels) => accept(labels, snapshot!.key)}
            onDismiss={dismiss}
          />
        </div>
      </details>
    {/if}
    {#if snapshot.canUseAI}
      <details>
        <summary class={summaryClass}> Suggest labels with AI </summary>
        <p class="mt-1 text-xs text-theme-text">
          Send this entry's title, category and description, plus a limited set
          of visible vault label names, to your configured AI provider. Notes
          and other entries' text are not sent.
        </p>
        <button
          type="button"
          class={buttonClass}
          disabled={pending || saving}
          aria-busy={pending}
          onclick={requestAI}
        >
          {pending ? "Finding labels…" : "Analyse with AI"}
        </button>
      </details>
    {/if}
    <p
      role="status"
      class={feedback?.key === snapshot.key && !feedback.quiet
        ? "text-xs text-theme-text"
        : "sr-only"}
    >
      {feedback?.key === snapshot.key ? feedback.text : ""}
    </p>
  </div>
{/if}
