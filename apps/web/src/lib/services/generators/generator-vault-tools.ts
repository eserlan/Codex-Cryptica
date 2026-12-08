import type { Entity, VaultMinimal } from "schema";
import {
  VAULT_TOOL_DECLARATIONS,
  executeVaultToolCall,
  type VaultToolDependencies,
} from "@codex/ai-engine/vault-tools";
import type { AISearchService } from "@codex/ai-engine";
import { runOracleToolLoop } from "@codex/oracle-engine";

export const MAX_GENERATOR_TOOL_ROUNDS = 2;
const GENERATOR_TOOL_CHAR_BUDGET = 12_000;

export type GeneratorVaultSource = Omit<VaultMinimal, "activeVaultId"> & {
  activeVaultId?: string | null;
};

/**
 * Builds a read-only `VaultToolDependencies` snapshot for an active vault,
 * or returns `null` when no vault is active or no entities are loaded
 * (e.g. public no-login `/generators`).
 */
export function createVaultToolDepsSnapshot(
  vaultSource: GeneratorVaultSource | null | undefined,
  searchService?: AISearchService,
): VaultToolDependencies | null {
  const vaultId = vaultSource?.activeVaultId;
  if (!vaultId) return null;
  const entitiesRecord = vaultSource.entities ?? {};
  const allEntities = vaultSource.allEntities ?? Object.values(entitiesRecord);
  if (allEntities.length === 0 && Object.keys(entitiesRecord).length === 0) {
    return null;
  }

  const entitiesRef = vaultSource.entities;
  const snapshotEntities = { ...entitiesRecord };
  const snapshotAllEntities = [...allEntities];
  const isSameVaultSnapshot = () =>
    vaultSource.activeVaultId === vaultId &&
    vaultSource.entities === entitiesRef;

  return {
    vault: {
      activeVaultId: vaultId,
      selectedEntityId: vaultSource.selectedEntityId,
      entities: snapshotEntities,
      allEntities: snapshotAllEntities,
      inboundConnections: vaultSource.inboundConnections,
      defaultVisibility: vaultSource.defaultVisibility,
      isGuest: vaultSource.isGuest,
    },
    searchService,
    getEntity: (id: string): Entity | undefined => {
      if (isSameVaultSnapshot() && vaultSource.entities?.[id]) {
        return vaultSource.entities[id];
      }
      return (
        snapshotEntities[id] ??
        snapshotAllEntities.find((entity) => entity.id === id)
      );
    },
    loadEntityContent: vaultSource.loadEntityContent
      ? async (id: string, signal?: AbortSignal) => {
          if (signal?.aborted) {
            const error = new Error("Vault tool execution aborted");
            error.name = "AbortError";
            throw error;
          }
          if (!isSameVaultSnapshot()) {
            return undefined;
          }
          await vaultSource.loadEntityContent?.(id);
          if (signal?.aborted || !isSameVaultSnapshot()) {
            return undefined;
          }
          const entity = vaultSource.entities?.[id];
          return entity
            ? { content: entity.content, lore: entity.lore }
            : undefined;
        }
      : undefined,
  };
}

interface GeneratorModelLike {
  generateContent(
    request: any,
    options?: { signal?: AbortSignal },
  ): Promise<{
    response: {
      text?: () => string;
      candidates?: ReadonlyArray<{
        content?: {
          parts?: ReadonlyArray<{
            text?: string;
            functionCall?: { name: string; args?: object };
          }>;
        };
      }>;
    };
  }>;
}

export interface RunGeneratorVaultToolLoopOptions {
  model: GeneratorModelLike;
  prompt: string;
  generationConfig: Record<string, unknown>;
  vaultToolDeps: VaultToolDependencies;
  signal?: AbortSignal;
  maxRounds?: number;
  maxToolResponseChars?: number;
}

/**
 * Executes a bounded browser-side vault tool-calling loop for in-app
 * generators using `runOracleToolLoop` and `executeVaultToolCall`.
 */
export async function runGeneratorVaultToolLoop(
  options: RunGeneratorVaultToolLoopOptions,
): Promise<string> {
  const { model, prompt, generationConfig, vaultToolDeps, signal } = options;

  const result = await runOracleToolLoop({
    initialMessages: [{ role: "user", content: prompt }],
    maxRounds: options.maxRounds ?? MAX_GENERATOR_TOOL_ROUNDS,
    maxToolResponseChars:
      options.maxToolResponseChars ?? GENERATOR_TOOL_CHAR_BUDGET,
    signal,
    invokeModel: async (messages, includeTools) => {
      const response = await model.generateContent(
        {
          contents: messages.map((message) => ({
            role: message.role === "assistant" ? "model" : "user",
            parts: message.parts?.length
              ? message.parts
              : [{ text: message.content }],
          })),
          generationConfig,
          ...(includeTools
            ? { tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }] }
            : {}),
        },
        signal ? { signal } : undefined,
      );

      const parts = response?.response?.candidates?.[0]?.content?.parts ?? [];
      const functionCalls = parts
        .map((part) => part?.functionCall)
        .filter((call): call is { name: string; args?: object } =>
          Boolean(call && typeof call.name === "string"),
        )
        .map((call) => ({
          name: call.name,
          ...(call.args ? { args: call.args as Record<string, unknown> } : {}),
        }));
      const text =
        typeof response?.response?.text === "function"
          ? response.response.text()
          : parts
              .map((part) => (typeof part?.text === "string" ? part.text : ""))
              .join("");

      return {
        ...(text ? { text } : {}),
        ...(functionCalls.length ? { functionCalls } : {}),
      };
    },
    executeTool: (call, toolSignal) =>
      executeVaultToolCall(call, {
        ...vaultToolDeps,
        signal: toolSignal ?? signal,
      }),
  });

  return result.text;
}
