import type { AdventureSession } from "./types";

/** Stable secret IDs for GM-only scenario text, so the reveal lifecycle can use them. */
export const SCENARIO_TRUTH_SECRET_ID = "scenario-baseline-truth";

export const SCENARIO_IF_INVESTIGATED_SECRET_ID = "scenario-if-investigated";

export function scenarioEventSecretId(eventId: string): string {
  return `scenario-event-${eventId.trim()}`;
}

export function scenarioSecretSources(
  session: AdventureSession,
): Array<{ id: string; text: string; revealed: boolean }> {
  const items = session.scenarioCollection?.items ?? [];
  return items
    .flatMap((scenario) => [
      {
        id: scenario.secretBindings.truth,
        text: scenario.gmOnly.truth,
        revealed: scenario.revealedSecretIds.includes(
          scenario.secretBindings.truth,
        ),
      },
      ...(scenario.gmOnly.ifInvestigated?.trim() &&
      scenario.secretBindings.ifInvestigated
        ? [
            {
              id: scenario.secretBindings.ifInvestigated,
              text: scenario.gmOnly.ifInvestigated,
              revealed: scenario.revealedSecretIds.includes(
                scenario.secretBindings.ifInvestigated,
              ),
            },
          ]
        : []),
      ...(scenario.pressure?.expectedConsequence?.trim() &&
      scenario.pressure.triggeredAtMinute === undefined
        ? [
            {
              id: `scenario-pressure-${scenario.id}`,
              text: scenario.pressure.expectedConsequence,
              revealed: false,
            },
          ]
        : []),
      ...eventSecretSources(scenario),
    ])
    .filter((source) => source.text.trim().length > 0);
}

/**
 * Structured scenario secrets live in the collection and are projected into
 * the guard. They are not duplicated into the capped legacy secret array.
 */
export function ensureScenarioSecrets(
  session: AdventureSession,
): AdventureSession {
  return session;
}

type Scenario = NonNullable<
  AdventureSession["scenarioCollection"]
>["items"][number];

function eventSecretSources(
  scenario: Scenario,
): Array<{ id: string; text: string; revealed: boolean }> {
  return scenario.events
    .filter((event) => event.visibility === "gm")
    .flatMap((event) => {
      const id = Object.hasOwn(scenario.secretBindings.eventIds, event.id)
        ? scenario.secretBindings.eventIds[event.id]
        : undefined;
      return id
        ? [
            {
              id,
              text: event.text,
              revealed: scenario.revealedSecretIds.includes(id),
            },
          ]
        : [];
    });
}
