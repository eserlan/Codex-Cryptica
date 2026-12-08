import { entityContentHash, type LoreEntry } from "@codex/oracle-engine";
import type { Entity, VaultMinimal } from "schema";
import { buildConnectionContext } from "./context-retrieval-connections";
import type { RetrievalDiagnostics } from "./context-retrieval-diagnostics";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import type { RetrievalSearchResults } from "./context-retrieval-search";
import { buildLinkedSummaryLines } from "./pinned-context";
import { getConsolidatedContext } from "./text-generation-context";

const maxChars = 10000;

interface AddEntityOptions {
  enrichment?: boolean;
  pinned?: boolean;
  matchType?: string;
}

interface PreparedSnippet {
  id: string;
  header: string;
  prefix: string;
  rawContent: string;
  mainContent: string;
  connectionContext: string;
}

interface ContextSources {
  pinned: string[];
  activeId: string | null;
  primaryEntityId?: string;
  focusIds: string[];
  results: RetrievalSearchResults;
  lastEntityId?: string;
  rejectedSuggestedHits: boolean;
  relatedIds: string[];
}

/** Per-turn context budget and ordered lore entries. */
export class RetrievalContextAssembly {
  private readonly contextMap = new Map<string, string>();
  private currentTotal: number;
  readonly sourceIds: string[] = [];
  readonly entries: LoreEntry[] = [];

  constructor(
    private readonly options: {
      vault: VaultMinimal;
      diagnostics: RetrievalDiagnostics;
      exclusions: Set<string>;
      activeId: string | null;
      styleContext: string;
      hydratedPinnedOverflow: Set<string>;
      consolidate?: typeof getConsolidatedContext;
    },
  ) {
    this.currentTotal = options.styleContext.length;
  }

  get isEmpty() {
    return this.contextMap.size === 0;
  }
  private get isFull() {
    return this.currentTotal >= maxChars;
  }

  private storeEntry(id: string, snippet: string, hash: string) {
    this.contextMap.set(id, snippet);
    this.sourceIds.push(id);
    this.entries.push({ id, snippet, hash });
  }

  private emitPinnedMarker(
    id: string,
    header: string,
    rawContent: string,
    enforceBudget: boolean,
    matchType?: string,
  ) {
    const marker = `${header}[truncated content]`;
    if (enforceBudget && this.currentTotal + marker.length + 2 > maxChars) {
      this.options.diagnostics.record(id, "omitted", matchType, "budget");
      return;
    }
    this.storeEntry(id, marker, entityContentHash(rawContent));
    if (enforceBudget) this.currentTotal += marker.length + 2;
    this.options.diagnostics.record(id, "truncated", matchType, "budget");
  }

  private addOverBudgetEntry(
    entry: PreparedSnippet,
    options: AddEntityOptions,
  ) {
    if (!options.enrichment) {
      // The active-file prefix must not alter the truncated body or delta hash.
      const stableHeaderLength = entry.header.length - entry.prefix.length;
      const allowed =
        maxChars -
        this.currentTotal -
        (stableHeaderLength + entry.connectionContext.length + 50);
      if (allowed > 100) {
        const truncated =
          entry.mainContent.slice(0, allowed) + "... [truncated content]";
        this.storeEntry(
          entry.id,
          `${entry.header}${truncated}${entry.connectionContext}`,
          entityContentHash(`${entry.rawContent}${entry.connectionContext}`),
        );
        this.currentTotal = maxChars;
        this.options.diagnostics.record(
          entry.id,
          "truncated",
          options.matchType,
          "budget",
        );
        return;
      }
      if (options.pinned) {
        // Loaded pins retain a marker even after the body budget is exhausted.
        this.emitPinnedMarker(
          entry.id,
          entry.header,
          entry.rawContent,
          false,
          options.matchType,
        );
        return;
      }
    }
    this.options.diagnostics.record(
      entry.id,
      "omitted",
      options.matchType,
      "budget",
    );
  }

  private eligibleEntity(id: string, matchType?: string) {
    if (this.contextMap.has(id)) return;
    const { vault, diagnostics, exclusions } = this.options;
    const entity = vault.entities[id];
    if (!entity || exclusions.has(entity.title)) {
      diagnostics.record(id, "omitted", matchType, "excluded");
      return;
    }
    if (!isRetrievalEntityVisible(entity, vault)) return;
    return entity;
  }

  private prepareSnippet(
    id: string,
    entity: Entity,
    options: AddEntityOptions,
  ): PreparedSnippet {
    const consolidate = this.options.consolidate || getConsolidatedContext;
    const mainContent = options.enrichment
      ? (entity.content || "").trim()
      : consolidate(entity, { isGuest: this.options.vault.isGuest });
    const prefix = id === this.options.activeId ? "[ACTIVE FILE] " : "";
    const header = `--- ${prefix}File: ${entity.title} ---\n`;
    return {
      id,
      header,
      prefix,
      rawContent: entity.content || "",
      mainContent,
      connectionContext: "",
    };
  }

  addEntity(id: string, options: AddEntityOptions = {}) {
    const entity = this.eligibleEntity(id, options.matchType);
    if (!entity) return;
    const entry = this.prepareSnippet(id, entity, options);
    if (options.pinned && this.options.hydratedPinnedOverflow.has(id)) {
      this.emitPinnedMarker(
        id,
        entry.header,
        entry.rawContent,
        true,
        options.matchType,
      );
      return;
    }
    const connectionContext = buildConnectionContext(id, this.options.vault);
    entry.connectionContext = connectionContext;
    const { mainContent, header, rawContent } = entry;
    if (!mainContent && !connectionContext && !options.enrichment) {
      this.options.diagnostics.record(
        id,
        "omitted",
        options.matchType,
        "empty",
      );
      return;
    }
    const snippet = mainContent
      ? `${header}${mainContent}${connectionContext}`
      : `${header}${connectionContext.trimStart()}`;
    if (this.currentTotal + snippet.length > maxChars) {
      this.addOverBudgetEntry(entry, options);
      return;
    }
    this.storeEntry(
      id,
      snippet,
      entityContentHash(`${rawContent}${connectionContext}`),
    );
    this.options.diagnostics.record(id, "delivered", options.matchType);
    this.currentTotal += snippet.length + 2;
  }

  private addUntilFull(ids: string[], options: AddEntityOptions) {
    for (const id of ids) {
      if (this.isFull) break;
      this.addEntity(id, options);
    }
  }

  private addSearchResults(results: RetrievalSearchResults) {
    for (const result of results) {
      if (!this.isFull) {
        this.addEntity(result.id);
      } else if (!this.contextMap.has(result.id)) {
        this.options.diagnostics.recordCandidate({
          id: result.id,
          matchType: result.matchType,
          score: result.score,
          status: "omitted",
          reason: "budget",
        });
      }
    }
  }

  private addSearchConnections(results: RetrievalSearchResults) {
    for (const result of results.slice(0, 3)) {
      if (this.isFull) break;
      const entity = this.options.vault.entities[result.id];
      if (!entity) continue;
      for (const connection of entity.connections || []) {
        if (this.isFull) break;
        this.addEntity(connection.target, {
          enrichment: true,
          matchType: "connection",
        });
      }
    }
  }

  addSources(sources: ContextSources) {
    for (const id of sources.pinned)
      this.addEntity(id, { pinned: true, matchType: "pinned" });
    if (sources.activeId)
      this.addEntity(sources.activeId, { matchType: "active" });
    // Resolve the subject before other hits can consume its budget (#4055).
    if (sources.primaryEntityId)
      this.addEntity(sources.primaryEntityId, { matchType: "focus" });
    this.addUntilFull(sources.focusIds, { matchType: "focus" });
    this.addSearchResults(sources.results);
    if (
      sources.lastEntityId &&
      !sources.rejectedSuggestedHits &&
      !this.isFull
    ) {
      this.addEntity(sources.lastEntityId, { matchType: "focus" });
    }
    this.addSearchConnections(sources.results);
    this.addUntilFull(sources.relatedIds, { enrichment: true });
  }

  content(pinned: string[]): string {
    let content = Array.from(this.contextMap.values()).join("\n\n");
    const linkedLines = buildLinkedSummaryLines(
      pinned,
      this.options.vault,
      Math.max(0, maxChars - this.currentTotal),
    );
    if (linkedLines.length > 0)
      content += `\n\n--- Linked entities ---\n${linkedLines.join("\n")}`;
    return content;
  }
}
