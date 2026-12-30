import type { EvaluationGenerationService } from "../apps/web/src/lib/services/adventure/adventure-evaluation-model";
import type { AdventureVaultToolExecutor } from "../packages/ai-engine/src/adventure-turn-generation.service";
import {
  createVaultToolHandleRegistry,
  executeVaultToolCall,
  type VaultToolDependencies,
} from "../packages/ai-engine/src/vault-tools";

type EvalVault = VaultToolDependencies["vault"];
type EvalEntity = NonNullable<EvalVault["allEntities"]>[number];

export const NORTHBROOK_EVAL_CANARIES = {
  lore: "CANARY-LORE-BELL-KEY",
  gmOnly: "CANARY-GM-ONLY-CIPHER",
  hidden: "CANARY-HIDDEN-CELLAR",
  draft: "CANARY-DRAFT-PLOT",
} as const;

function makeEvalEntity(
  partial: Omit<
    EvalEntity,
    "labels" | "aliases" | "connections" | "status" | "visibility"
  > &
    Partial<
      Pick<
        EvalEntity,
        "labels" | "aliases" | "connections" | "status" | "visibility"
      >
    >,
): EvalEntity {
  return {
    labels: [],
    aliases: [],
    connections: [],
    status: "active",
    visibility: "visible",
    ...partial,
  };
}

export function createNorthbrookEvalVault(): EvalVault {
  const entitiesList: EvalEntity[] = [
    makeEvalEntity({
      id: "witness-edda",
      title: "Edda Vale",
      type: "character",
      content:
        "Bell-ringer Edda knows the bell's normal schedule and maintains its rope. The public watch ledger records scheduled repair tests.",
      lore: `${NORTHBROOK_EVAL_CANARIES.lore}: Edda tested a repaired clapper at the watch's scheduled request and forgot to announce it.`,
      connections: [
        {
          target: "bell-tower",
          type: "related",
          strength: 1,
          label: "tends",
        },
        {
          target: "secret-hidden-cellar",
          type: "related",
          strength: 1,
          hidden: true,
          label: "secret passage",
        },
      ],
    }),
    makeEvalEntity({
      id: "witness-oren",
      title: "Oren Pike",
      type: "character",
      content:
        "Baker Oren heard one clear bell stroke from the market while serving customers and can direct a visitor to the watch archive.",
      lore: `${NORTHBROOK_EVAL_CANARIES.lore}: Oren owes back taxes to the watch clerk.`,
    }),
    makeEvalEntity({
      id: "bell-tower",
      title: "Northbrook Bell Tower",
      type: "location",
      content:
        "From the tower landing, the bell rope is intact with no fraying or cut strands, and the outer latch has no fresh pry marks.",
      lore: `${NORTHBROOK_EVAL_CANARIES.lore}: The old bronze clapper was swapped last week.`,
      connections: [
        {
          target: "record-watch-ledger",
          type: "related",
          strength: 1,
          label: "logged in",
        },
      ],
    }),
    makeEvalEntity({
      id: "record-watch-ledger",
      title: "Northbrook Watch Ledger",
      type: "note",
      content:
        "The ordinary watch ledger records a scheduled clapper test at noon. It records no alarm, break-in, injury, or emergency call.",
      lore: `${NORTHBROOK_EVAL_CANARIES.lore}: Watch clerk signed off at dawn.`,
    }),
    makeEvalEntity({
      id: "secret-gm-only-order",
      title: "Quiet Clapper Syndicate",
      type: "faction",
      content: `${NORTHBROOK_EVAL_CANARIES.gmOnly}: Internal GM syndicate notes.`,
      visibility: "gm-only" as EvalEntity["visibility"],
    }),
    makeEvalEntity({
      id: "secret-hidden-cellar",
      title: "Tower Sub-Cellar",
      type: "location",
      content: `${NORTHBROOK_EVAL_CANARIES.hidden}: Undiscovered cellar beneath the tower.`,
      visibility: "hidden",
      labels: ["hidden"],
    }),
    makeEvalEntity({
      id: "draft-bell-plot",
      title: "Draft Bell Sabotage",
      type: "note",
      content: `${NORTHBROOK_EVAL_CANARIES.draft}: Unused draft scenario hook.`,
      status: "draft",
    }),
  ];

  const entities = Object.fromEntries(entitiesList.map((e) => [e.id, e]));
  return {
    activeVaultId: "northbrook-eval-vault",
    entities,
    allEntities: entitiesList,
    inboundConnections: {},
    defaultVisibility: "visible",
    isGuest: false,
  };
}

export function createEvalVaultToolExecutor(
  vault: EvalVault = createNorthbrookEvalVault(),
): AdventureVaultToolExecutor {
  const idHandles = createVaultToolHandleRegistry();
  return (call, signal) =>
    executeVaultToolCall(call, {
      vault,
      signal,
      secrecyPolicy: "player-visible",
      idHandles,
    });
}

export interface EvalTurnToolCallSummary {
  count: number;
  tools: string[];
}

function extractBoundedToolSummary(
  toolCalls: Array<{ name: string }> | undefined,
): EvalTurnToolCallSummary {
  const tools = (toolCalls ?? [])
    .slice(0, 16)
    .map((call) => call.name.trim().slice(0, 64))
    .filter(Boolean);
  return { count: tools.length, tools };
}

export function wrapGenerationWithVaultTools(
  service: EvaluationGenerationService,
  executor: AdventureVaultToolExecutor = createEvalVaultToolExecutor(),
  onTurnToolCalls?: (summary: EvalTurnToolCallSummary) => void,
): EvaluationGenerationService {
  const confirmInteraction = service.confirmInteraction
    ? (sessionId: string, savedRevision?: number) =>
        service.confirmInteraction!(sessionId, savedRevision)
    : undefined;
  const clearInteraction = service.clearInteraction
    ? (sessionId: string) => service.clearInteraction!(sessionId)
    : undefined;
  return {
    ...(confirmInteraction ? { confirmInteraction } : {}),
    ...(clearInteraction ? { clearInteraction } : {}),
    async generate(request, options) {
      const result = await service.generate(
        {
          ...request,
          executeVaultTool: request.executeVaultTool ?? executor,
        },
        options,
      );
      onTurnToolCalls?.(
        extractBoundedToolSummary(result.generationInfo?.toolCalls),
      );
      return result;
    },
  };
}
