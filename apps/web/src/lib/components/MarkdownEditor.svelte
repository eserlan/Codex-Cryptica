<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { Editor, mergeAttributes } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import { Markdown } from "tiptap-markdown";
  import Link from "@tiptap/extension-link";
  import Image from "@tiptap/extension-image";
  import { BubbleMenu } from "@tiptap/extension-bubble-menu";
  import { goto } from "$app/navigation";

  import { Table } from "@tiptap/extension-table";
  import { TableRow } from "@tiptap/extension-table-row";
  import { TableCell } from "@tiptap/extension-table-cell";
  import { TableHeader } from "@tiptap/extension-table-header";
  import { EmbedExtension } from "./editor/EmbedExtension";
  import { MarkdownTablePasteExtension } from "./editor/MarkdownTablePasteExtension";
  import { protectVaultImageSource } from "./editor/vault-image";
  import {
    createMarkdownSyncState,
    emitMarkdownUpdate,
    resolveMarkdownSyncAction,
  } from "./editor/markdown-sync";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { openCanvasHref } from "#lib/stores/ui/navigation.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import type { Mark } from "@tiptap/pm/model";
  import {
    decodeEntityLinkId,
    ENTITY_LINK_HREF_PREFIX,
    parseWikilinkParts,
  } from "@codex/vault-engine";
  import {
    createEntityAutoLinkExtension,
    ENTITY_INDEX_CHANGED_META,
    type EntityAutoLinkOptions,
  } from "./editor/EntityAutoLinkExtension";
  import type { EntityIndexEntry } from "#lib/utils/entity-mention-detector.js";

  import EditorToolbar from "./editor/EditorToolbar.svelte";
  import EditorBubbleMenu from "./editor/EditorBubbleMenu.svelte";

  import { mount, unmount } from "svelte";

  let {
    content = "",
    editable = true,
    onUpdate,
    entityIndex = [],
    currentEntityId = "",
    onEntityClick = () => {},
    label = "Lore editor",
    compact = false,
    onSubmitShortcut,
    testId,
  }: {
    content: string;
    editable?: boolean;
    onUpdate?: (markdown: string) => void;
    /** Flat array of vault entity titles + aliases (lowercase) for auto-link detection. */
    entityIndex?: EntityIndexEntry[];
    /** ID of the entity being viewed — suppresses self-links. */
    currentEntityId?: string;
    /** Navigation callback invoked when a detected entity link is clicked. */
    onEntityClick?: (id: string) => void;
    /**
     * Accessible name for the editing surface. Tiptap renders a
     * `role="textbox"` div, which has no implicit name, so without this the
     * editor is an anonymous input to a screen reader (axe:
     * aria-input-field-name).
     */
    label?: string;
    /**
     * A small inline variant for short notes (the Session Journal): smaller
     * type, a short editing area, and a toolbar cut down to inline marks and
     * lists, with no Zen mode. Same editor, same Markdown round-trip.
     */
    compact?: boolean;
    /** Ctrl/Cmd+Enter, e.g. to submit a composer. */
    onSubmitShortcut?: () => void;
    /** Set as `data-testid` on the editing surface. */
    testId?: string;
  } = $props();

  // A default parameter only covers `undefined`, so an explicit "" (or
  // whitespace) from a caller would leave the role="textbox" unnamed again,
  // which is the exact violation the label exists to prevent.
  const editorLabel = $derived(label?.trim() ? label.trim() : "Lore editor");

  const entityLookup = $derived.by(() => {
    const map = new Map<string, string>();
    for (const entry of entityIndex) {
      if (entry.id === currentEntityId) continue;
      if (!map.has(entry.text)) {
        map.set(entry.text, entry.id);
      }
    }
    return map;
  });

  function applyReadOnlyWikilinks(
    ed: Editor,
    lookup: Map<string, string>,
  ): void {
    const linkMarkType = ed.schema.marks.link;
    const replacements: Array<{
      from: number;
      to: number;
      display: string;
      entityId?: string;
      marks: readonly Mark[];
    }> = [];

    ed.state.doc.descendants((node, pos, parent) => {
      if (parent?.type.spec.code) return false;
      if (!node.isText || !node.text) return;
      if (
        node.marks.some(
          (m) =>
            m.type.name === "code" ||
            m.type.spec.code ||
            m.type.name === "link",
        )
      ) {
        return;
      }

      const regex = /\[\[([^[\]]*?)\]\]/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(node.text)) !== null) {
        const { target, display } = parseWikilinkParts(match[1]);
        const normalized = target.trim().toLowerCase();
        const entityId = normalized ? lookup.get(normalized) : undefined;
        replacements.push({
          from: pos + match.index,
          to: pos + match.index + match[0].length,
          display,
          entityId,
          marks: node.marks,
        });
      }
    });

    if (replacements.length === 0) return;

    const tr = ed.state.tr.setMeta("addToHistory", false);
    for (let i = replacements.length - 1; i >= 0; i--) {
      const { from, to, display, entityId, marks } = replacements[i];
      if (!display) {
        tr.delete(from, to);
        continue;
      }
      const nextMarks =
        entityId && linkMarkType
          ? [
              ...marks,
              linkMarkType.create({
                href: `${ENTITY_LINK_HREF_PREFIX}${encodeURIComponent(entityId)}`,
              }),
            ]
          : marks;
      tr.replaceWith(from, to, ed.schema.text(display, nextMarks));
    }
    ed.view.dispatch(tr);
  }

  // Options object shared with the EntityAutoLinkExtension closure.
  // Getters are used so the plugin reads current prop values at call-time
  // rather than capturing initial values (avoids Svelte state_referenced_locally
  // warning and keeps the object in sync without mutation).
  const autoLinkOptions: EntityAutoLinkOptions = {
    get entityIndex() {
      return entityIndex;
    },
    get currentEntityId() {
      return currentEntityId;
    },
    get onEntityClick() {
      return onEntityClick;
    },
  };

  let element: HTMLDivElement;
  let editor = $state<Editor | null>(null);
  let bubbleMenuComponent: ReturnType<typeof mount> | undefined;
  let isZenMode = $state(false);
  const resolvedVaultImages = new Map<string, string>();

  const EntityAwareLink = Link.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        "data-entity-id": {
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute("data-entity-id"),
          renderHTML: (attrs: Record<string, unknown>) => {
            const href =
              typeof attrs.href === "string" ? attrs.href : undefined;
            if (!href?.startsWith(ENTITY_LINK_HREF_PREFIX)) return {};
            const entityId = decodeEntityLinkId(href);
            if (!entityId) return {};
            return {
              "data-entity-id": entityId,
              class:
                "entity-auto-link text-theme-text underline cursor-pointer",
              role: "link",
              tabindex: "0",
            };
          },
        },
      };
    },
  });

  const VaultImage = Image.extend({
    renderHTML({ HTMLAttributes }) {
      return [
        "img",
        mergeAttributes(
          this.options.HTMLAttributes,
          protectVaultImageSource(HTMLAttributes),
        ),
      ];
    },
  });

  async function resolveLocalImages() {
    const images = element?.querySelectorAll<HTMLImageElement>(
      "img[data-vault-asset-path]",
    );
    for (const image of images ?? []) {
      const assetPath = image.dataset.vaultAssetPath;
      if (!assetPath) continue;
      let resolved = resolvedVaultImages.get(assetPath);
      if (!resolved) {
        resolved = await vault.resolveImageUrl(assetPath);
        if (!resolved) continue;
        resolvedVaultImages.set(assetPath, resolved);
      }
      if (image.isConnected) {
        image.src = resolved;
      }
    }
  }

  const toggleZenMode = () => {
    isZenMode = !isZenMode;
  };

  onMount(() => {
    const menuDom = document.createElement("div");

    editor = new Editor({
      element: element,
      extensions: [
        StarterKit.configure({
          // Disable link in StarterKit to avoid duplication warning
          link: false,
        } as any),
        Markdown.configure({
          html: true,
          transformPastedText: false,
          transformCopiedText: true,
        }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        MarkdownTablePasteExtension,
        EmbedExtension,
        createEntityAutoLinkExtension(autoLinkOptions),
        EntityAwareLink.configure({
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            class: "text-theme-text underline cursor-pointer",
          },
        }) as any,
        VaultImage.configure({
          allowBase64: false,
          HTMLAttributes: {
            class: "rounded-lg border border-theme-primary/25 shadow-lg",
          },
        }),
        BubbleMenu.configure({
          element: menuDom,
          pluginKey: "bubbleMenu",
        }),
      ],
      editorProps: {
        attributes: {
          class: compact
            ? "prose prose-sm max-w-none focus:outline-none min-h-[3rem] font-body text-xs leading-relaxed text-theme-text prose-p:my-1 prose-p:text-theme-text prose-strong:text-theme-text prose-em:text-theme-text prose-ul:my-1 prose-li:my-0 prose-li:text-theme-text"
            : "prose max-w-none focus:outline-none min-h-[100px] font-body text-lg leading-relaxed text-theme-text",
          "aria-label": editorLabel,
          ...(testId ? { "data-testid": testId } : {}),
        },
        handleKeyDown: (_view, event) => {
          if (
            onSubmitShortcut &&
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            onSubmitShortcut();
            return true;
          }
          return false;
        },
      },
      content: content,
      editable: editable,
      onUpdate: ({ editor: ed }) => {
        if (editable)
          emitMarkdownUpdate(syncState, () => readMarkdown(ed), onUpdate);
      },
    });
    if (!editable) applyReadOnlyWikilinks(editor, entityLookup);
    syncState.lastAppliedContent = content;
    syncState.lastAppliedEditable = editable;
    syncState.lastAppliedLookup = entityLookup;
    void resolveLocalImages();

    try {
      bubbleMenuComponent = mount(EditorBubbleMenu, {
        target: menuDom,
        props: { editor },
      });
    } catch (e) {
      console.error("Failed to mount Bubble Menu", e);
    }
  });

  export function insertEmbed(src: string) {
    editor?.commands.insertContent({
      type: "embedWidget",
      attrs: { src },
    });
  }

  let syncState = createMarkdownSyncState();
  const readMarkdown = (ed: Editor): string =>
    (ed.storage as any).markdown.getMarkdown();

  $effect(() => {
    const activeEditor = editor;
    if (!activeEditor || content === undefined) return;
    const action = resolveMarkdownSyncAction(
      syncState,
      { content, editable, entityLookup },
      () => readMarkdown(activeEditor),
    );
    if (action !== "none") {
      activeEditor.commands.setContent(content);
      if (action === "apply-readonly") {
        applyReadOnlyWikilinks(activeEditor, entityLookup);
      }
      void resolveLocalImages();
    }
    syncState.lastAppliedContent = content;
    syncState.lastAppliedEditable = editable;
    syncState.lastAppliedLookup = entityLookup;
  });

  $effect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  });

  // Entity auto-link reactivity bridge: when entityIndex or currentEntityId
  // props change, dispatch a no-op transaction so the plugin's apply hook can
  // refresh decorations (skipping unchanged index snapshots).
  // The options object uses getters so it always reads current prop values
  // (onEntityClick is read at click time so callback identity changes do not
  // trigger decoration rebuilds).
  $effect(() => {
    // Declare reactive dependencies (getters read current prop values at call-time).
    void entityIndex;
    void currentEntityId;
    // Always dispatch when deps change so the cached DecorationSet stays current
    // even when entityIndex updates while the editor is in edit mode.
    // The editable gate lives in props.decorations() — not here — so dispatching
    // in edit mode is harmless: the plugin simply returns DecorationSet.empty.
    if (editor) {
      editor.view.dispatch(
        editor.state.tr.setMeta(ENTITY_INDEX_CHANGED_META, true),
      );
    }
  });

  onDestroy(() => {
    syncState = createMarkdownSyncState();
    for (const assetPath of resolvedVaultImages.keys()) {
      vault.releaseImageUrl(assetPath);
    }
    resolvedVaultImages.clear();
    if (bubbleMenuComponent) {
      try {
        unmount(bubbleMenuComponent);
      } catch (e) {
        console.warn("Failed to unmount bubble menu", {
          error: e,
          component: bubbleMenuComponent,
        });
      }
    }
    if (editor) {
      editor.destroy();
    }
  });
</script>

<div
  class="markdown-editor-container flex flex-col relative w-full h-full"
  class:zen-mode={isZenMode}
  class:compact
>
  <!-- Fixed Toolbar at the top -->
  {#if editable && editor}
    <EditorToolbar
      {editor}
      {isZenMode}
      onToggleZenMode={toggleZenMode}
      {compact}
    />
  {/if}

  <div
    bind:this={element}
    class="tiptap-editor-wrapper flex-1"
    class:readonly={!editable}
    class:compact
    onclickcapture={(e) => {
      const target = e.target as HTMLElement;
      const anchor = target?.closest<HTMLAnchorElement>("a[href]");
      const href = anchor?.getAttribute("href");
      if (!editable && href?.startsWith(ENTITY_LINK_HREF_PREFIX)) {
        e.preventDefault();
        return;
      }
      if (!editable && href && openCanvasHref(href, goto)) {
        e.preventDefault();
        return;
      }
      if (target && target.tagName === "IMG") {
        const img = target as HTMLImageElement;
        const rect = img.getBoundingClientRect();
        modalUIStore.openLightbox(img.src, img.alt || "Image", {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        });
      }
    }}
    onkeydowncapture={(e) => {
      if (e.key === "Enter") {
        const target = e.target as HTMLElement;
        if (target && target.tagName === "IMG") {
          const img = target as HTMLImageElement;
          const rect = img.getBoundingClientRect();
          modalUIStore.openLightbox(img.src, img.alt || "Image", {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          });
        }
      }
    }}
    role="presentation"
  ></div>
</div>

<style>
  .markdown-editor-container {
    /* Default state */
    transition: all 0.2s ease-in-out;
  }

  /* Zen Mode State - applied via class toggle in EditorToolbar logic */
  :global(.markdown-editor-container.zen-mode) {
    position: fixed;
    top: var(--header-height, 65px); /* Below main app header */
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 150; /* High enough to be above aside and modals if needed */
    background-color: var(--color-theme-bg);
    padding: 0; /* Remove padding to allow toolbar to be flush top */
  }

  :global(.markdown-editor-container.zen-mode .tiptap-editor-wrapper) {
    max-width: 800px;
    margin: 2rem auto; /* Add margin here instead */
    height: calc(100% - 4rem);
    border: none;
    background: transparent;
  }

  .tiptap-editor-wrapper {
    min-height: 200px;
    background: var(--color-theme-bg);
    color: var(--color-theme-text);
    border: 1px solid var(--color-theme-border);
    border-radius: 4px;
    padding: 1rem;
    overflow-y: auto;
  }

  .tiptap-editor-wrapper.compact {
    min-height: 3.5rem;
    max-height: 10rem;
    padding: 0.375rem 0.5rem;
  }

  .tiptap-editor-wrapper.readonly {
    min-height: 0;
    border-color: transparent;
    background: transparent;
    padding: 0;
  }

  /* Short text needs no spare room under it when it cannot be edited. */
  .tiptap-editor-wrapper.readonly :global(.ProseMirror) {
    min-height: 0;
  }

  :global(.ProseMirror) {
    outline: none;
    height: 100%;
  }

  :global(.ProseMirror img) {
    cursor: zoom-in;
    transition: transform 0.2s ease-in-out;
  }

  :global(.ProseMirror img:hover) {
    transform: scale(1.02);
  }

  :global(.ProseMirror > :first-child) {
    margin-top: 0 !important;
  }

  :global(.ProseMirror table) {
    border-collapse: collapse;
    margin: 1rem 0;
    overflow: hidden;
    width: 100%;
  }

  :global(.ProseMirror td),
  :global(.ProseMirror th) {
    min-width: 1em;
    border: 1px solid var(--color-theme-border);
    padding: 8px 12px;
    vertical-align: top;
    box-sizing: border-box;
    position: relative;
  }

  :global(.ProseMirror th) {
    font-weight: 700;
    text-align: left;
    background-color: color-mix(
      in srgb,
      var(--color-theme-primary),
      transparent 80%
    );
    color: var(--color-theme-primary);
    border-color: var(--color-theme-border);
  }

  /* The `prose` class puts ~1.25em top/bottom margin on every <p>, even the
     empty placeholder paragraph tiptap keeps in a blank cell. Left alone,
     that margin makes table rows (especially empty ones) balloon in height. */
  :global(.ProseMirror td p),
  :global(.ProseMirror th p) {
    margin: 0;
  }

  :global(.ProseMirror h1),
  :global(.ProseMirror h2),
  :global(.ProseMirror h3) {
    color: var(--color-theme-primary);
    font-weight: 700;
    margin-top: 1.5em;
    margin-bottom: 0.5em;
  }

  :global(.ProseMirror h1) {
    font-size: 1.5em;
  }
  :global(.ProseMirror h2) {
    font-size: 1.25em;
  }
  :global(.ProseMirror h3) {
    font-size: 1.1em;
  }

  :global(.ProseMirror ul) {
    list-style-type: disc;
    margin-left: 1.5rem;
    margin-bottom: 1rem;
  }

  :global(.ProseMirror ol) {
    list-style-type: decimal;
    margin-left: 1.5rem;
    margin-bottom: 1rem;
  }

  :global(.ProseMirror li) {
    margin-bottom: 0.25rem;
  }

  :global(.ProseMirror blockquote) {
    border-left: 3px solid var(--color-theme-primary);
    padding-left: 1rem;
    margin-left: 0;
    margin-right: 0;
    margin-top: 1rem;
    margin-bottom: 1rem;
    font-style: italic;
    color: var(--color-theme-muted);
  }

  :global(.ProseMirror .selectedCell:after) {
    z-index: 2;
    position: absolute;
    content: "";
    left: 0;
    right: 0;
    top: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--color-theme-primary), transparent 90%);
    pointer-events: none;
  }

  :global(.ProseMirror p.is-editor-empty:first-child::before) {
    color: var(--color-theme-muted);
    content: attr(data-placeholder);
    float: left;
    height: 0;
    pointer-events: none;
  }
</style>
