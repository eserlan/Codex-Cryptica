import type { Entity } from "schema";
import {
  createScenarioState,
  type AdventureSession,
  type ScenarioItem,
  type SourceRecordReference,
  type WorldEntryContext,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type {
  AdventureSourceRecord,
  AdventureSourceResolver,
} from "./adventure-context-records";

/** Small source fixtures shared by the context modules' unit tests. */
export function contextSession(
  overrides: Partial<AdventureSession> = {},
): AdventureSession {
  return {
    ...initialSession({
      vaultId: "vault-context",
      title: "The flooded crossing",
      premise: "Find the missing ferryman.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "A traveller",
      },
      now: "2026-12-04T00:00:00.000Z",
      idGenerator: () => "context-session",
    }),
    ...overrides,
  };
}

export function contextWorldEntry(
  overrides: Partial<WorldEntryContext> = {},
): WorldEntryContext {
  return {
    version: 1,
    intent: "explore",
    location: { kind: "provisional", name: "The crossing" },
    ...overrides,
  };
}

export function contextReference(
  recordId: string,
  overrides: Partial<SourceRecordReference> = {},
): SourceRecordReference {
  return {
    recordId,
    displayName: recordId,
    recordType: "location",
    role: "anchor",
    availability: "available",
    ...overrides,
  };
}

export function contextScenario(
  id: string,
  overrides: Partial<ScenarioItem> = {},
): ScenarioItem {
  return {
    ...createScenarioState({
      id,
      origin: { kind: "manual", manualId: id },
      playerVisible: { rumour: `${id} rumour`, lead: `${id} lead` },
      gmOnly: { truth: `${id} truth` },
    }),
    knowledge: "heard",
    anchorRefs: [],
    revealedSecretIds: [],
    secretBindings: { truth: `${id}-secret`, eventIds: {} },
    ...overrides,
  };
}

export function contextRecord(
  id: string,
  overrides: Partial<AdventureSourceRecord> = {},
): AdventureSourceRecord {
  return { id, title: id, type: "location", text: `${id} body`, ...overrides };
}

export function contextEntity(
  id: string,
  overrides: Partial<Entity> = {},
): Entity {
  return {
    id,
    title: id,
    type: "location",
    content: `${id} indexed body`,
    connections: [],
    ...overrides,
  } as Entity;
}

export function contextResolver(
  overrides: Partial<AdventureSourceResolver> = {},
): AdventureSourceResolver {
  return {
    getById: async () => null,
    search: async () => [],
    ...overrides,
  };
}
