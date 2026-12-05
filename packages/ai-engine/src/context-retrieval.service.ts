import { isEntityVisible } from "schema";
import { getConsolidatedContext } from "./text-generation-context";
import type { ContextRetrievalService, VaultMinimal } from "schema";
import {
  entityContentHash,
  type LoreEntry,
  type OracleRetrievedCandidateDiagnostic,
} from "@codex/oracle-engine";
import { getAISearchService, type AISearchService } from "./config";
import { buildLinkedSummaryLines, filterPinnedIds } from "./pinned-context";
import { collectRelatedEntityIds, filterVisibleIds } from "./polity-recall";
import {
  hasDistinctiveTerms,
  isUnrelatedSuggestedSearch,
} from "./retrieval-evidence";

export class DefaultContextRetrievalService implements ContextRetrievalService {
  private styleCache: string | null = null;
  private styleTitleCache: string | null = null;
  private cachedVaultId: string | null = null;
  private _searchService?: AISearchService;

  constructor(searchService?: AISearchService) {
    this._searchService = searchService;
  }

  private get searchService() {
    return this._searchService || getAISearchService();
  }

  private async hydrateEntityContent(
    vault: VaultMinimal,
    id: string,
  ): Promise<void> {
    if (!vault.loadEntityContent) return;
    const loaded = await vault.loadEntityContent(id);
    if (!loaded || typeof loaded !== "object") return;
    const target = vault.entities?.[id];
    if (!target) return;
    if (typeof loaded.content === "string") {
      target.content = loaded.content;
    }
    if (typeof loaded.lore === "string") {
      target.lore = loaded.lore;
    }
  }

  getConsolidatedContext(entity: any, options?: { isGuest?: boolean }): string {
    return getConsolidatedContext(entity, options);
  }

  private escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * Guest sessions never populate the shared worker-backed search index
   * (it's keyed off the host's local IndexedDB entity store), so `search()`
   * falls back to a lightweight in-memory scan over the guest bundle's own
   * entities. Visibility filtering still applies to callers downstream.
   */
  private async guestSearch(
    query: string,
    vault: VaultMinimal,
    options: { limit?: number } = {},
  ): Promise<Array<{ id: string; score: number; matchType: string }>> {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);
    if (terms.length === 0) return [];

    const entities = vault.allEntities || Object.values(vault.entities || {});
    const results: Array<{ id: string; score: number; matchType: string }> = [];

    for (const entity of entities as any[]) {
      const title = (entity.title || "").toLowerCase();
      const aliases = (entity.aliases || []).join(" ").toLowerCase();
      const content = (entity.content || "").toLowerCase();

      let score = 0;
      let matchType: "title" | "aliases" | "content" = "content";
      for (const term of terms) {
        if (title.includes(term)) {
          score += 1;
          matchType = "title";
        } else if (aliases.includes(term)) {
          score += 0.7;
          if (matchType !== "title") matchType = "aliases";
        } else if (content.includes(term)) {
          score += 0.3;
        }
      }

      if (score > 0) {
        results.push({
          id: entity.id,
          score: Math.min(score / terms.length, 1),
          matchType,
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return options.limit ? results.slice(0, options.limit) : results;
  }

  private async search(
    query: string,
    vault: VaultMinimal,
    options: { limit?: number; includeDrafts?: boolean } = {},
  ) {
    if (vault.isGuest) {
      return this.guestSearch(query, vault, options);
    }
    return this.searchService.search(query, options);
  }

  private findExplicitSubject(
    query: string,
    vault: VaultMinimal,
  ): string | undefined {
    const queryLower = query.toLowerCase();

    if ((vault as any).titleAndAliasIndex) {
      const index = (vault as any).titleAndAliasIndex;
      for (const entry of index) {
        if (entry.status === "draft") continue;

        if (vault.isGuest) {
          const realEntity = vault.entities?.[entry.entityId];
          const checkEntity = realEntity || {
            visibility: entry.visibility,
            labels: entry.labels,
          };
          if (
            !isEntityVisible(checkEntity as any, {
              sharedMode: true,
              defaultVisibility: vault.defaultVisibility,
            })
          ) {
            continue;
          }
        }

        const text = entry.lowercaseText;
        let matched = false;
        if (text.length > 2) {
          if (queryLower.includes(text)) matched = true;
        } else {
          const pattern = new RegExp(`\\b${this.escapeRegExp(text)}\\b`);
          if (pattern.test(queryLower)) matched = true;
        }

        if (matched) {
          return entry.entityId;
        }
      }
      return undefined;
    }

    const matches = [];
    const entities = vault.entities || {};

    for (const id in entities) {
      const e = entities[id];

      // Enforce Fog of War for guests in explicit subject matching
      if (
        vault.isGuest &&
        !isEntityVisible(e, {
          sharedMode: true,
          defaultVisibility: vault.defaultVisibility,
        })
      ) {
        continue;
      }

      const titleLower = e.title.toLowerCase();
      let matched = false;

      if (titleLower.length > 2) {
        if (queryLower.includes(titleLower)) matched = true;
      } else {
        const pattern = new RegExp(`\\b${this.escapeRegExp(titleLower)}\\b`);
        if (pattern.test(queryLower)) matched = true;
      }

      if (matched) matches.push(e);
    }

    matches.sort((a: any, b: any) => b.title.length - a.title.length);

    return matches[0]?.id;
  }

  private isFollowUp(query: string): boolean {
    const q = query.toLowerCase().trim();
    const followUpPatterns = [
      /^tell me more$/i,
      /^more$/i,
      /^elaborate$/i,
      /^anything else\??$/i,
      /^and\b/i,
      /^what about (it|him|her|them|that|she|he|they)\??$/i,
    ];

    const isShort = q.split(/\s+/).length <= 3;
    if (isShort) {
      const pronounOnlyPattern =
        /^(it|him|her|them|that|she|he|they|his|hers|its)\??$/i;
      if (pronounOnlyPattern.test(q)) return true;
    }

    return followUpPatterns.some((p) => p.test(q));
  }

  async retrieveContext(
    query: string,
    excludeTitles: Set<string>,
    vault: VaultMinimal,
    lastEntityId?: string,
    _isImage: boolean = false,
    options: { pinnedEntityIds?: string[]; focusEntityIds?: string[] } = {},
  ): Promise<{
    content: string;
    primaryEntityId?: string;
    sourceIds: string[];
    entries: LoreEntry[];
    activeStyleTitle?: string;
    noRelevantMatch?: boolean;
    diagnostics?: {
      candidates: OracleRetrievedCandidateDiagnostic[];
    };
  }> {
    let styleContext = "";
    let activeStyleTitle: string | undefined;

    const currentVaultId = vault.activeVaultId || vault.id || "default";
    if (this.cachedVaultId !== currentVaultId) {
      this.clearStyleCache();
      this.cachedVaultId = currentVaultId;
    }

    // 1. Retrieve Global Art Style (Influences tone/description)
    if (this.styleCache !== null) {
      styleContext = this.styleCache;
      activeStyleTitle = this.styleTitleCache || undefined;
    } else {
      const styleResults = await this.search(
        "art style direction visual aesthetic style guide",
        vault,
        { limit: 3, includeDrafts: true },
      );
      const styleKeywords = [
        "art style",
        "visual aesthetic",
        "style guide",
        "art direction",
        "visual direction",
      ];
      let bestStyleId: string | undefined;

      for (const res of styleResults) {
        if (res.score > 0.4) {
          const ent = vault.entities[res.id];
          const title = ent?.title?.toLowerCase() || "";
          if (styleKeywords.some((kw) => title.includes(kw))) {
            bestStyleId = res.id;
            break;
          }
        }
      }

      if (bestStyleId) {
        const styleId = bestStyleId;
        await this.hydrateEntityContent(vault, styleId);
        const styleEntity = vault.entities[styleId];
        const isVisible =
          !vault.isGuest ||
          (styleEntity &&
            isEntityVisible(styleEntity, {
              sharedMode: true,
              defaultVisibility: vault.defaultVisibility,
            }));

        if (styleEntity && isVisible) {
          styleContext = `--- GLOBAL ART STYLE ---\n${this.getConsolidatedContext(styleEntity, { isGuest: vault.isGuest })}\n\n`;
          activeStyleTitle = styleEntity.title;
          this.styleCache = styleContext;
          this.styleTitleCache = activeStyleTitle || "";
        }
      }
    }

    // Ensure the style entity itself isn't treated as a subject in the prose.
    // We use a local set to avoid polluting the caller's excludeTitles,
    // which would suppress the "Available Records" fallback logic below.
    const internalExclusions = new Set(excludeTitles);
    if (activeStyleTitle) {
      internalExclusions.add(activeStyleTitle);
    }

    let results = await this.search(query, vault, {
      limit: 8,
      includeDrafts: true,
    });

    // Enforce Fog of War for guests in search results
    if (vault.isGuest) {
      results = results.filter((res: any) => {
        const entity = vault.entities[res.id];
        return (
          entity &&
          isEntityVisible(entity, {
            sharedMode: true,
            defaultVisibility: vault.defaultVisibility,
          })
        );
      });
    }

    if (results.length === 0) {
      const keywords = query
        .toLowerCase()
        .replace(/[^\w\s']/g, "")
        .split(/\s+/)
        .filter(
          (w) =>
            w.length > 2 &&
            ![
              "the",
              "and",
              "was",
              "for",
              "who",
              "how",
              "did",
              "his",
              "her",
              "they",
              "with",
              "from",
            ].includes(w),
        );

      if (keywords.length > 0) {
        results = await this.search(keywords.join(" "), vault, {
          limit: 8,
          includeDrafts: true,
        });

        // Enforce Fog of War for guests in keyword results
        if (vault.isGuest) {
          results = results.filter((res: any) => {
            const entity = vault.entities[res.id];
            return (
              entity &&
              isEntityVisible(entity, {
                sharedMode: true,
                defaultVisibility: vault.defaultVisibility,
              })
            );
          });
        }
      }
    }

    const activeId = vault.selectedEntityId;
    // Explicit `@` mentions (#4052) are validated here, so a stale or
    // hand-edited id cannot bypass the visibility rules.
    const pinned = filterPinnedIds(options.pinnedEntityIds, vault);
    const explicitSubject = this.findExplicitSubject(query, vault);
    // Carried-over conversation focus applies only when no new subject is named (#5546).
    const focusIds = explicitSubject
      ? []
      : filterVisibleIds(options.focusEntityIds, vault);
    const topSearchResult = results[0];
    const isHighConfidenceSearch =
      topSearchResult && topSearchResult.score >= 0.6;
    const isFollowUp = this.isFollowUp(query);

    let primaryEntityId: string | undefined;

    if (pinned.length > 0) {
      primaryEntityId = pinned[0];
    } else if (explicitSubject) {
      primaryEntityId = explicitSubject;
    } else if (focusIds.length > 0) {
      primaryEntityId = focusIds[0];
    } else if (isHighConfidenceSearch) {
      primaryEntityId = topSearchResult.id;
    } else if (isFollowUp && lastEntityId) {
      const lastEntity = vault.entities[lastEntityId];
      const isVisible =
        !vault.isGuest ||
        (lastEntity &&
          isEntityVisible(lastEntity, {
            sharedMode: true,
            defaultVisibility: vault.defaultVisibility,
          }));
      if (isVisible) primaryEntityId = lastEntityId;
    } else {
      const activeEntity = activeId ? vault.entities[activeId] : null;
      const isActiveVisible =
        !vault.isGuest ||
        (activeEntity &&
          isEntityVisible(activeEntity, {
            sharedMode: true,
            defaultVisibility: vault.defaultVisibility,
          }));
      primaryEntityId = isActiveVisible
        ? activeId || topSearchResult?.id
        : topSearchResult?.id;
    }

    const recallAnchorIds = Array.from(
      new Set(
        [explicitSubject, ...focusIds, primaryEntityId].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    );
    const relatedIds =
      results.length <= 2 || explicitSubject || focusIds.length > 0
        ? collectRelatedEntityIds(recallAnchorIds, vault)
        : [];

    // Pre-load content for entity IDs that will contribute to the oracle
    // context.  This is needed because graph entities start with content = ""
    // (lazy-loaded); the Dexie round-trip is batched here to keep the loop
    // below synchronous.  Pinned IDs are capped to a budget-aligned window so
    // a query with hundreds of @mentions cannot fan out unbounded OPFS reads.
    const MAX_HYDRATED_PINNED = 20;
    const pinnedToHydrate = pinned.slice(0, MAX_HYDRATED_PINNED);
    const hydratedPinnedOverflow = new Set(pinned.slice(MAX_HYDRATED_PINNED));
    if (vault.loadEntityContent) {
      const candidateIds = new Set<string>();
      for (const id of pinnedToHydrate) candidateIds.add(id);
      if (activeId) candidateIds.add(activeId);
      if (explicitSubject) candidateIds.add(explicitSubject);
      if (primaryEntityId) candidateIds.add(primaryEntityId);
      if (lastEntityId) candidateIds.add(lastEntityId);
      for (const id of focusIds) candidateIds.add(id);
      for (const id of relatedIds) candidateIds.add(id);
      for (const res of results) candidateIds.add(res.id);
      // Also pre-fetch connections of the top 3 results.
      for (const res of results.slice(0, 3)) {
        const e = vault.entities[res.id];
        if (e?.connections) {
          for (const c of e.connections) {
            candidateIds.add(c.target);
          }
        }
      }
      await Promise.all(
        Array.from(candidateIds).map((id) =>
          this.hydrateEntityContent(vault, id),
        ),
      );
    }

    // FlexSearch's suggested hits can carry a high field-weight score even
    // when none of the user's distinctive terms occurs in the retrieved lore.
    // Only reject the whole hit set when there is *zero* lexical evidence and
    // the user has not anchored this turn to an explicit/active/follow-up file.
    // Record bodies are hydrated above so lore-only hits remain eligible.
    const activeRecord = activeId ? vault.entities[activeId] : null;
    const validActiveRecord =
      !!activeRecord &&
      (!vault.isGuest ||
        isEntityVisible(activeRecord, {
          sharedMode: true,
          defaultVisibility: vault.defaultVisibility,
        }));
    // Entities the user picked with `@` are an explicit anchor too (#4052).
    const hasSubjectAnchor =
      pinned.length > 0 ||
      !!explicitSubject ||
      focusIds.length > 0 ||
      validActiveRecord ||
      (isFollowUp && !!lastEntityId && primaryEntityId === lastEntityId);
    const rejectedSuggestedHits =
      !hasSubjectAnchor && isUnrelatedSuggestedSearch(query, results, vault);
    const searchMetaById = new Map<
      string,
      { matchType?: string; score?: number }
    >();
    const candidateDiagnostics = new Map<
      string,
      OracleRetrievedCandidateDiagnostic
    >();
    const recordCandidate = (entry: OracleRetrievedCandidateDiagnostic) => {
      if (vault.isGuest) return;
      const existing = candidateDiagnostics.get(entry.id);
      if (
        existing &&
        (existing.status === "delivered" || existing.status === "truncated")
      ) {
        return;
      }
      candidateDiagnostics.set(entry.id, entry);
    };
    for (const res of results) {
      searchMetaById.set(res.id, {
        matchType: res.matchType,
        score: res.score,
      });
    }
    if (rejectedSuggestedHits) {
      for (const res of results) {
        recordCandidate({
          id: res.id,
          matchType: res.matchType,
          score: res.score,
          status: "omitted",
          reason: "rejected-suggested",
        });
      }
      results = [];
      primaryEntityId = undefined;
    }
    // Signal "no evidence" only when hits were rejected, or when a specific
    // question found nothing and there is no conversation subject to fall back
    // on. Chit-chat, one-word prompts and ongoing conversations keep the old
    // behaviour.
    const noRelevantMatch =
      rejectedSuggestedHits ||
      (!hasSubjectAnchor &&
        !lastEntityId &&
        results.length === 0 &&
        hasDistinctiveTerms(query));

    const contextMap = new Map<string, string>();
    const sourceIds: string[] = [];
    // Per-entity records for lore-delta tracking. The hash covers the stable
    // body only (mainContent + connections), excluding the volatile
    // `[ACTIVE FILE]` header so toggling the active file does not force resends.
    const entries: LoreEntry[] = [];
    const MAX_CHARS = 10000;
    let currentTotal = styleContext.length;

    const recordStatus = (
      id: string,
      status: OracleRetrievedCandidateDiagnostic["status"],
      fallbackMatchType?: string,
      reason?: string,
    ) => {
      const meta = searchMetaById.get(id);
      recordCandidate({
        id,
        matchType: meta?.matchType ?? fallbackMatchType,
        score: meta?.score,
        status,
        ...(reason ? { reason } : {}),
      });
    };

    const addEntityToContext = (
      id: string,
      isEnrichment: boolean = false,
      isPinned: boolean = false,
      fallbackMatchType?: string,
    ) => {
      if (contextMap.has(id)) return;
      const entity = vault.entities[id];
      if (!entity || internalExclusions.has(entity.title)) {
        recordStatus(id, "omitted", fallbackMatchType, "excluded");
        return;
      }

      // Enforce Fog of War for guests
      if (
        vault.isGuest &&
        !isEntityVisible(entity, {
          sharedMode: true,
          defaultVisibility: vault.defaultVisibility,
        })
      ) {
        return;
      }

      const mainContent = isEnrichment
        ? (entity.content || "").trim()
        : this.getConsolidatedContext(entity, { isGuest: vault.isGuest });

      const isActive = id === activeId;
      const prefix = isActive ? "[ACTIVE FILE] " : "";
      const header = `--- ${prefix}File: ${entity.title} ---\n`;

      const emitPinnedTruncationMarker = (enforceBudget: boolean) => {
        const marker = `${header}[truncated content]`;
        if (enforceBudget && currentTotal + marker.length + 2 > MAX_CHARS) {
          recordStatus(id, "omitted", fallbackMatchType, "budget");
          return;
        }
        contextMap.set(id, marker);
        sourceIds.push(id);
        entries.push({
          id,
          snippet: marker,
          hash: entityContentHash(entity.content || ""),
        });
        if (enforceBudget) {
          currentTotal += marker.length + 2;
        }
        recordStatus(id, "truncated", fallbackMatchType, "budget");
      };

      if (isPinned && hydratedPinnedOverflow.has(id)) {
        emitPinnedTruncationMarker(true);
        return;
      }

      let connectionContext = "";

      // ⚡ Bolt Optimization: Replace .reduce() that returns an array with an imperative loop to eliminate closure allocation overhead.
      const outbound: string[] = [];
      const connections = entity.connections || [];
      for (const c of connections) {
        const targetEntity = vault.entities[c.target];
        if (
          targetEntity &&
          (!vault.isGuest ||
            isEntityVisible(targetEntity, {
              sharedMode: true,
              defaultVisibility: vault.defaultVisibility,
            }))
        ) {
          outbound.push(
            `- ${entity.title} → ${c.label || c.type} → ${targetEntity.title}`,
          );
        }
      }

      // ⚡ Bolt Optimization: Replace .reduce() that returns an array with an imperative loop to eliminate closure allocation overhead.
      const inbound: string[] = [];
      const inboundConn = vault.inboundConnections[id] || [];
      for (const item of inboundConn) {
        const sourceEntity = vault.entities[item.sourceId];
        if (
          sourceEntity &&
          (!vault.isGuest ||
            isEntityVisible(sourceEntity, {
              sharedMode: true,
              defaultVisibility: vault.defaultVisibility,
            }))
        ) {
          inbound.push(
            `- ${sourceEntity.title} → ${item.connection.label || item.connection.type} → ${entity.title}`,
          );
        }
      }

      if (outbound.length > 0 || inbound.length > 0) {
        connectionContext =
          "\n--- Connections ---\n" + [...outbound, ...inbound].join("\n");
      }

      if (!mainContent && !connectionContext && !isEnrichment) {
        recordStatus(id, "omitted", fallbackMatchType, "empty");
        return;
      }

      const fullSnippet = mainContent
        ? `${header}${mainContent}${connectionContext}`
        : `${header}${connectionContext.trimStart()}`;

      if (currentTotal + fullSnippet.length > MAX_CHARS) {
        if (!isEnrichment) {
          // Exclude the volatile `[ACTIVE FILE]` prefix from the budget so the
          // truncated body length (and thus its hash) is stable when the active
          // file toggles — otherwise delta tracking would force needless resends.
          const stableHeaderLen = header.length - prefix.length;
          const overhead = stableHeaderLen + connectionContext.length + 50;
          const allowed = MAX_CHARS - currentTotal - overhead;
          if (allowed > 100) {
            const truncated =
              mainContent.slice(0, allowed) + "... [truncated content]";
            const truncatedSnippet = `${header}${truncated}${connectionContext}`;
            contextMap.set(id, truncatedSnippet);
            sourceIds.push(id);
            entries.push({
              id,
              snippet: truncatedSnippet,
              hash: entityContentHash(
                `${entity.content || ""}${connectionContext}`,
              ),
            });
            currentTotal = MAX_CHARS;
            recordStatus(id, "truncated", fallbackMatchType, "budget");
            return;
          } else if (isPinned) {
            // A pinned entity the user chose must not vanish silently when the
            // budget is spent: keep its header and mark the trimmed body.
            emitPinnedTruncationMarker(false);
            return;
          }
        }
        recordStatus(id, "omitted", fallbackMatchType, "budget");
        return;
      }

      contextMap.set(id, fullSnippet);
      sourceIds.push(id);
      entries.push({
        id,
        snippet: fullSnippet,
        hash: entityContentHash(`${entity.content || ""}${connectionContext}`),
      });
      recordStatus(id, "delivered", fallbackMatchType);
      currentTotal += fullSnippet.length + 2;
    };

    for (const id of pinned) addEntityToContext(id, false, true, "pinned");
    if (activeId) addEntityToContext(activeId, false, false, "active");
    // The resolved subject goes in before other search hits so a run of
    // similar records cannot use up the budget and leave it out (#4055).
    if (primaryEntityId)
      addEntityToContext(primaryEntityId, false, false, "focus");
    for (const id of focusIds) {
      if (currentTotal >= MAX_CHARS) break;
      addEntityToContext(id, false, false, "focus");
    }

    for (const res of results) {
      if (currentTotal >= MAX_CHARS) {
        if (!contextMap.has(res.id)) {
          recordCandidate({
            id: res.id,
            matchType: res.matchType,
            score: res.score,
            status: "omitted",
            reason: "budget",
          });
        }
        continue;
      }
      addEntityToContext(res.id);
    }

    if (lastEntityId && !rejectedSuggestedHits && currentTotal < MAX_CHARS) {
      addEntityToContext(lastEntityId, false, false, "focus");
    }

    const topResults = results.slice(0, 3);
    for (const res of topResults) {
      if (currentTotal >= MAX_CHARS) break;
      const entity = vault.entities[res.id];
      if (!entity) continue;

      const connections = entity.connections || [];
      for (const conn of connections) {
        if (currentTotal >= MAX_CHARS) break;
        addEntityToContext(conn.target, true, false, "connection");
      }
    }

    for (const id of relatedIds) {
      if (currentTotal >= MAX_CHARS) break;
      addEntityToContext(id, true);
    }

    if (sourceIds.length > 0) {
      console.log(
        `[ContextRetrievalService] Consulted ${sourceIds.length} records:`,
        sourceIds,
      );
    }

    let finalContent = Array.from(contextMap.values()).join("\n\n");
    const linkedLines = buildLinkedSummaryLines(
      pinned,
      vault,
      Math.max(0, MAX_CHARS - currentTotal),
    );
    if (linkedLines.length > 0) {
      finalContent += `\n\n--- Linked entities ---\n${linkedLines.join("\n")}`;
    }
    if (contextMap.size === 0 && excludeTitles.size === 0) {
      // ⚡ Bolt Optimization: Use pre-derived vault.allEntities and build string in a single pass
      // to avoid an extra titles array from .map(), reducing GC overhead.
      // When vault.allEntities is present, this also avoids an Object.values() allocation.
      let allTitles = "";
      let first = true;

      if ((vault as any).titleAndAliasIndex) {
        const index = (vault as any).titleAndAliasIndex;
        const seen = new Set<string>();
        for (const entry of index) {
          if (entry.isAlias || entry.status === "draft") continue;
          if (seen.has(entry.entityId)) continue;
          seen.add(entry.entityId);

          const title = entry.actualTitle;
          if (title && !internalExclusions.has(title)) {
            if (vault.isGuest) {
              const realEntity = vault.entities?.[entry.entityId];
              const checkEntity = realEntity || {
                visibility: entry.visibility,
                labels: entry.labels,
              };
              if (
                !isEntityVisible(checkEntity as any, {
                  sharedMode: true,
                  defaultVisibility: vault.defaultVisibility,
                })
              ) {
                continue;
              }
            }
            if (!first) {
              allTitles += ", ";
            }
            allTitles += title;
            first = false;
          }
        }
      } else {
        const allEntities =
          vault.allEntities || Object.values(vault.entities || {});
        const count = allEntities.length;
        for (let i = 0; i < count; i++) {
          const e = allEntities[i];
          const title = e.title;
          if (title && !internalExclusions.has(title)) {
            // Enforce Fog of War for guests in title list
            if (
              vault.isGuest &&
              !isEntityVisible(e, {
                sharedMode: true,
                defaultVisibility: vault.defaultVisibility,
              })
            ) {
              continue;
            }

            if (!first) {
              allTitles += ", ";
            }
            allTitles += title;
            first = false;
          }
        }
      }

      if (allTitles) {
        finalContent = `--- Available Records ---\nYou have records on the following subjects: ${allTitles}. None specifically matched, but they are available.`;
      }
    }

    if (noRelevantMatch) {
      const note =
        "--- Retrieval Status ---\nNo relevant Vault evidence was found for this turn. Listed record names are navigation hints, not supporting facts.\n\n";
      // Stateless path only. It is kept out of `entries`: the Interactions
      // lore delta sends an entry once and never withdraws it, so a stored
      // note would keep weakening later, grounded turns. That path gets the
      // per-turn status in the model query instead.
      finalContent = note + finalContent;
    }

    // The global art-style block follows the same send-once / resend-on-change
    // rule under a synthetic id so it is not re-uploaded every turn.
    if (styleContext) {
      entries.unshift({
        id: "__style__",
        snippet: styleContext,
        hash: entityContentHash(styleContext),
      });
    }

    return {
      content: styleContext + finalContent,
      primaryEntityId: primaryEntityId || undefined,
      sourceIds,
      entries,
      activeStyleTitle,
      noRelevantMatch,
      ...(vault.isGuest
        ? {}
        : {
            diagnostics: {
              candidates: Array.from(candidateDiagnostics.values()),
            },
          }),
    };
  }

  clearStyleCache() {
    this.styleCache = null;
    this.styleTitleCache = null;
    this.cachedVaultId = null;
  }
}

export const contextRetrievalService = new DefaultContextRetrievalService();
