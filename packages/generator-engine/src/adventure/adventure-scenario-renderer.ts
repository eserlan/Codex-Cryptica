/**
 * Structured AdventureScenarioDocument -> PublicGeneratorOutput Renderer (Phase 2).
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import type {
  AdventureHorizonSketch,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import { readDiscoveryClauses } from "./adventure-discovery-line";
import type { DiscoveryTableRow } from "./adventure-topology-tables";
import {
  formatSingleClimaxPiece,
  renderAdventureOutput,
  stripAdventureEmdashes,
} from "./adventure-local-renderer";

function formatScenarioCardBullet(
  title: string,
  body: string,
  detailState: "detailed" | "horizon",
  act: 1 | 2 | 3 | 4,
  horizon?: AdventureHorizonSketch,
): string {
  const prefix = detailState === "horizon" ? `[Horizon — Act ${act}] ` : "";
  const cleanTitle = stripAdventureEmdashes(title);
  const cleanBody = stripAdventureEmdashes(body);
  const base = `**${prefix}${cleanTitle}**: ${cleanBody}`;
  if (detailState !== "horizon" || !horizon) return base;
  const sub: string[] = [];
  if (horizon.hook?.trim()) {
    sub.push(`  - **Hook:** ${stripAdventureEmdashes(horizon.hook)}`);
  }
  if (horizon.stakes?.trim()) {
    sub.push(`  - **Stakes:** ${stripAdventureEmdashes(horizon.stakes)}`);
  }
  if (horizon.gate?.trim()) {
    sub.push(`  - **Gate:** ${stripAdventureEmdashes(horizon.gate)}`);
  }
  return sub.length ? `${base}\n${sub.join("\n")}` : base;
}

/**
 * Canonical renderer from a structured AdventureScenarioDocument to PublicGeneratorOutput.
 * Shared across initial generation and every Phase 2 Horizon expansion.
 */
export function renderAdventureScenarioToOutput(
  doc: AdventureScenarioDocument,
): PublicGeneratorOutput {
  const discoveryRows: DiscoveryTableRow[] = doc.discoveries.map((d) => ({
    title: stripAdventureEmdashes(d.title),
    foundAt: d.foundAt.map(stripAdventureEmdashes),
    ...(d.opens ? { opens: stripAdventureEmdashes(d.opens) } : {}),
  }));
  const hasDiscoveryTable = discoveryRows.some(
    (r) => r.foundAt.length > 0 || Boolean(r.opens?.trim()),
  );

  return renderAdventureOutput({
    title: doc.title,
    summary: doc.summary,
    genre: doc.genre,
    archetype: doc.archetype,
    coldOpen: doc.lockedTruth.coldOpen,
    initialSituation: doc.lockedTruth.initialSituation,
    primaryObjective: doc.lockedTruth.primaryObjective,
    routes: doc.lockedTruth.routes,
    clock: doc.lockedTruth.clock,
    clockSpec: doc.lockedTruth.clockSpec,
    routeSummary: doc.lockedTruth.routeSummary,
    hiddenTruth: doc.lockedTruth.hiddenTruth,
    villainMotive: doc.lockedTruth.villainMotive,
    midpointTurn: doc.lockedTruth.midpointTurn,
    keyLocations: doc.locations.map((l) => ({
      name: l.name,
      description:
        l.detailState === "horizon"
          ? `Act ${l.act} Horizon site awaiting play expansion.`
          : l.description,
      act: l.act,
      detailState: l.detailState,
      horizon: l.horizon,
      hazard: l.hazard,
      connectsTo: l.connectsTo,
      gatedBy: l.gatedBy,
      role: l.role,
      relation: l.relation,
      leverage: l.leverage,
      dilemma: l.dilemma,
    })),
    npcs: doc.npcs.map((n) => ({
      name: n.name,
      role:
        n.detailState === "horizon"
          ? `${n.role} (Act ${n.act} Horizon)`
          : n.role,
      act: n.act,
      detailState: n.detailState,
      horizon: n.horizon,
      agenda: n.agenda,
      tactic: n.tactic,
      operatesAt: n.operatesAt,
      opposes: n.opposes,
      relation: n.relation,
      goal: n.goal,
      secret: n.secret,
      leverage: n.leverage,
      dilemma: n.dilemma,
    })),
    threats: doc.threats.map((t) =>
      formatScenarioCardBullet(
        t.title,
        t.detailState === "horizon"
          ? `Act ${t.act} Horizon threat awaiting play expansion.`
          : t.escalates
            ? `${t.text} Escalates: ${t.escalates}`
            : t.text,
        t.detailState,
        t.act,
        t.horizon,
      ),
    ),
    discoveries: doc.discoveries.map((d) =>
      formatScenarioCardBullet(
        d.title,
        d.detailState === "horizon"
          ? `Act ${d.act} Horizon lead awaiting play expansion.`
          : hasDiscoveryTable
            ? readDiscoveryClauses(d.text).body || d.text
            : d.text,
        d.detailState,
        d.act,
        d.horizon,
      ),
    ),
    ...(hasDiscoveryTable ? { discoveryRows } : {}),
    escalationBeats: doc.escalationBeats,
    climaxSetPieces: doc.climaxSetPieces.map(formatSingleClimaxPiece),
    complications: doc.complications,
    rewards: doc.rewards,
    outcomes: doc.outcomes,
    hooks: doc.hooks,
    playUpdates: doc.playUpdates,
    adventureGraph: doc.graph,
    adventureScenario: doc,
  });
}
