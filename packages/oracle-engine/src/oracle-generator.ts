import type { ChatMessage, OracleExecutionContext } from "./types";
import { generateVisualizationFromPrompt } from "./visualization-image";
import { getVisibleEntity, retrieveForQuery } from "./oracle-query-context";
import {
  generateChatResponse,
  generateCreationResponse,
  type ChatGenerationOptions,
} from "./oracle-text-generation";
import { type Clock, systemClock } from "./runtime";
import {
  prepareEntityVisualizationPrompt,
  prepareUnlinkedVisualizationPrompt,
  type PreparedVisualizationPrompt,
  type VisualizationPromptInput,
  type VisualizationPromptOptions,
} from "./visualization-prompts";

export type {
  PreparedVisualizationPrompt,
  ReviewedVisualizationPrompt,
  VisualizationPromptInput,
  VisualizationPromptOptions,
} from "./visualization-prompts";

export class OracleGenerator {
  constructor(private readonly clock: Clock = systemClock) {}

  /**
   * Identifies the primary entity and gathered source IDs for a query
   * without triggering a full text generation cycle.
   */
  async identifyPrimaryEntity(
    query: string,
    context: OracleExecutionContext,
  ): Promise<{
    primaryEntityId?: string;
    sourceIds: string[];
    searchQuery: string;
    /** Set when the query was read as a follow-up about this record. */
    focusTitle?: string;
  }> {
    const { primaryEntityId, sourceIds, searchQuery, focusTitle } =
      await this.retrieveForQuery(query, context);
    return { primaryEntityId, sourceIds, searchQuery, focusTitle };
  }

  private async retrieveForQuery(
    query: string,
    context: OracleExecutionContext,
    pinnedEntityIds: string[] = [],
  ) {
    return retrieveForQuery(query, context, pinnedEntityIds);
  }

  /** Builds context and streams an AI chat response. */
  async generateChatResponse(
    query: string,
    context: OracleExecutionContext,
    onPartial: (partial: string) => void,
    options: ChatGenerationOptions = {},
  ): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
    return generateChatResponse(query, context, onPartial, options, this.clock);
  }

  /** Generates a structured entity creation response. */
  async generateCreationResponse(
    query: string,
    context: OracleExecutionContext,
    onPartial: (partial: string) => void,
  ): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
    return generateCreationResponse(query, context, onPartial);
  }

  /**
   * Orchestrates the creation of a visual visualization for an entity.
   */
  async generateEntityVisualization(
    entityId: string,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    const prepared = await this.prepareEntityVisualizationPrompt(
      entityId,
      context,
    );
    return this.generateVisualizationFromPrompt(prepared, context);
  }

  async prepareEntityVisualizationPrompt(
    entityId: string,
    context: OracleExecutionContext,
    options: VisualizationPromptOptions = {},
  ): Promise<PreparedVisualizationPrompt> {
    return prepareEntityVisualizationPrompt(entityId, context, options);
  }

  /**
   * Orchestrates the creation of a visual visualization for a chat message.
   */
  async generateMessageVisualization(
    message: ChatMessage,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    const prepared = await this.prepareMessageVisualizationPrompt(
      message,
      context,
    );
    return this.generateVisualizationFromPrompt(prepared, context);
  }

  async prepareMessageVisualizationPrompt(
    message: ChatMessage,
    context: OracleExecutionContext,
    options: VisualizationPromptOptions = {},
  ): Promise<PreparedVisualizationPrompt> {
    if (message.entityId && context.vault.entities[message.entityId]) {
      return this.prepareEntityVisualizationPrompt(
        message.entityId,
        context,
        options,
      );
    }

    return prepareUnlinkedVisualizationPrompt(message, context, options);
  }

  /**
   * Accepts either a composed prompt with its negatives, or a bare string for
   * the manual-override path where the user has hand-edited the prompt.
   */
  async generateVisualizationFromPrompt(
    input: VisualizationPromptInput,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    return generateVisualizationFromPrompt(input, context);
  }

  private getVisibleEntity(context: OracleExecutionContext, entityId?: string) {
    return getVisibleEntity(context, entityId);
  }
}
