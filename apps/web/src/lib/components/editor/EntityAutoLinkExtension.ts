import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { decodeEntityLinkId } from "@codex/vault-engine";
import {
  areEntityIndexesEqual,
  compileEntityIndex,
  detectEntityMentionsWithIndex,
  snapshotEntityIndex,
  type CompiledEntityIndex,
  type EntityIndexEntry,
} from "#lib/utils/entity-mention-detector.js";

export type { EntityIndexEntry };

/** ProseMirror plugin key — exported so tests can inspect plugin state directly. */
// fallow-ignore-next-line unused-export
export const ENTITY_AUTO_LINK_KEY = new PluginKey<DecorationSet>(
  "entityAutoLink",
);

/**
 * Meta key used by MarkdownEditor.svelte's $effect to signal that the entity
 * index or currentEntityId may have changed. The plugin skips recompiling and
 * rebuilding when the index snapshot and currentEntityId are unchanged.
 */
export const ENTITY_INDEX_CHANGED_META = "entityIndexChanged";

export interface EntityAutoLinkOptions {
  /**
   * Flat array of title/alias entries (lowercase text) from the active vault.
   * May be mutated in-place or reassigned before dispatching
   * ENTITY_INDEX_CHANGED_META; snapshot equality checks detect both.
   */
  entityIndex: EntityIndexEntry[];

  /**
   * ID of the entity currently being rendered. Matches against this ID are
   * suppressed to prevent self-links. Updated in the $effect alongside entityIndex.
   */
  currentEntityId: string;

  /**
   * Navigation callback invoked when the user clicks a detected entity link.
   * The extension does not import any store — context-preserving routing is
   * the caller's responsibility (Constitution VIII).
   */
  onEntityClick: (entityId: string) => void;
}

/**
 * Creates a TipTap extension that decorates entity name occurrences in
 * read-mode content with clickable inline spans.
 *
 * The extension is DI-clean: it accepts all external dependencies via `options`
 * and does not import vault/layout stores directly.
 */
export function createEntityAutoLinkExtension(
  options: EntityAutoLinkOptions,
): Extension {
  return Extension.create({
    name: "entityAutoLink",

    addProseMirrorPlugins() {
      // `this.editor` is the TipTap Editor instance — captured in the closure so
      // `editor.isEditable` is read at render-time (not snapshot at creation).
      const editor = this.editor;

      // Compiled Aho-Corasick matcher + structural snapshot — refreshed only
      // when ENTITY_INDEX_CHANGED_META sees an actual entry change.
      let compiled = compileEntityIndex(options.entityIndex);
      let lastSnapshot = snapshotEntityIndex(options.entityIndex);
      let lastEntityId = options.currentEntityId;

      return [
        new Plugin({
          key: ENTITY_AUTO_LINK_KEY,

          // State cache: stores the computed DecorationSet for the current document.
          // The editable gate is applied in props.decorations() below, so the cache
          // always holds "what decorations would look like in read mode".
          state: {
            init(_config, state) {
              if (compiled.isEmpty) return DecorationSet.empty;
              return buildDecorations(state.doc, compiled, lastEntityId);
            },

            apply(tr, old, _prevState, newState) {
              const metaChanged = Boolean(
                tr.getMeta(ENTITY_INDEX_CHANGED_META),
              );
              let needsRebuild = tr.docChanged;

              if (metaChanged) {
                const nextIndex = options.entityIndex;
                const nextEntityId = options.currentEntityId;
                if (!areEntityIndexesEqual(lastSnapshot, nextIndex)) {
                  compiled = compileEntityIndex(nextIndex);
                  lastSnapshot = snapshotEntityIndex(nextIndex);
                  lastEntityId = nextEntityId;
                  needsRebuild = true;
                } else if (nextEntityId !== lastEntityId) {
                  lastEntityId = nextEntityId;
                  needsRebuild = true;
                }
              }

              if (!needsRebuild) return old;
              if (compiled.isEmpty) return DecorationSet.empty;
              return buildDecorations(newState.doc, compiled, lastEntityId);
            },
          },

          props: {
            /**
             * Called on every view render — including after setEditable() which
             * does not dispatch a transaction. The editable gate here ensures
             * decorations disappear immediately when the editor switches to edit
             * mode, without needing an intermediate transaction.
             */
            decorations(state) {
              if (editor.isEditable) return DecorationSet.empty;
              return (
                ENTITY_AUTO_LINK_KEY.getState(state) ?? DecorationSet.empty
              );
            },
          },

          view(editorView) {
            // Single delegated click listener — O(1) memory regardless of
            // decoration count (plan.md Decision 3).
            function handleClick(e: MouseEvent) {
              // Mirror the decoration gate: ignore clicks while editable so
              // future features or external code that emit data-entity-id in
              // edit mode cannot accidentally trigger navigation.
              if (editor.isEditable) return;
              const target = (e.target as HTMLElement).closest<HTMLElement>(
                "[data-entity-id]",
              );
              if (target?.dataset.entityId) {
                options.onEntityClick(target.dataset.entityId);
              }
            }

            editorView.dom.addEventListener("click", handleClick);

            return {
              destroy() {
                editorView.dom.removeEventListener("click", handleClick);
              },
            };
          },
        }),
      ];
    },
  });
}

function buildDecorations(
  doc: PMNode,
  compiled: CompiledEntityIndex,
  currentEntityId: string,
): DecorationSet {
  if (compiled.isEmpty) return DecorationSet.empty;

  const decos: Decoration[] = [];
  // First-occurrence-only: each entity ID is linked once per render.
  const seen = new Set<string>();

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    // Skip text nodes that already carry an explicit wikilink entity mark.
    const explicitEntityMark = node.marks.find(
      (mark) =>
        mark.type.name === "link" &&
        typeof mark.attrs?.href === "string" &&
        mark.attrs.href.startsWith("#codex-entity-"),
    );
    if (explicitEntityMark) {
      const href = explicitEntityMark.attrs.href as string;
      const existingId = decodeEntityLinkId(href);
      if (existingId) {
        seen.add(existingId);
        return;
      }
    }
    const matches = detectEntityMentionsWithIndex(
      node.text,
      compiled,
      currentEntityId,
    );
    for (const m of matches) {
      if (seen.has(m.entityId)) continue;
      seen.add(m.entityId);
      decos.push(
        Decoration.inline(pos + m.start, pos + m.end, {
          class: "entity-auto-link text-theme-text underline cursor-pointer",
          "data-entity-id": m.entityId,
          role: "link",
          tabindex: "0",
        }),
      );
    }
  });

  return DecorationSet.create(doc, decos);
}
