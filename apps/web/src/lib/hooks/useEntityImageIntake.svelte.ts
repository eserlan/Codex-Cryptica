import {
  applyEntityImageSource,
  canAcceptImageDrag,
  isEditableTarget,
  NO_IMAGE_FOUND,
  readDroppedImage,
  readPastedImage,
  type ApplyEntityImageDeps,
  type EntityImageSource,
} from "#lib/components/entity-detail/entity-image-intake.js";

export interface EntityImageIntakeOptions {
  /** The open entity, or null while nothing is open. */
  getEntity: () => { id: string; title: string } | null;
  /** False for guests and read-only views. */
  canEdit: () => boolean;
  /** The view's root element; pastes inside it are always ours. */
  getRoot: () => HTMLElement | null | undefined;
  /**
   * Whether a paste with nothing focused (the page body) belongs to this view.
   * The topmost entity view claims it, so Zen wins over the sidebar behind it.
   */
  ownsUnfocusedPaste: () => boolean;
  /**
   * Keeps an open edit in step, so Save does not put the old image back.
   * Gets the entity the image was saved on, which may no longer be the open one.
   */
  onImageSet?: (image: string, entityId: string) => void;
  deps: ApplyEntityImageDeps;
  /** Window to listen for pastes on; injectable for tests. */
  target?: Pick<Window, "addEventListener" | "removeEventListener">;
}

/** A paste with nothing focused lands on the page itself. */
function isUnfocusedTarget(target: EventTarget | null) {
  return (
    !target ||
    target === document ||
    target === document.body ||
    target === document.documentElement
  );
}

/**
 * Lets someone set an open entity's image by dropping a file or a web image
 * anywhere on the view, or by pasting one from the clipboard.
 */
export function useEntityImageIntake(options: EntityImageIntakeOptions) {
  let dragDepth = $state(0);
  let isSaving = $state(false);
  const isDraggingOver = $derived(dragDepth > 0);

  async function apply(source: EntityImageSource) {
    const entity = options.getEntity();
    if (!entity || isSaving) return;
    isSaving = true;
    try {
      const image = await applyEntityImageSource(
        entity.id,
        source,
        options.deps,
      );
      if (image) {
        options.onImageSet?.(image, entity.id);
        options.deps.notify(`Image set for ${entity.title}.`, "success");
      }
    } finally {
      isSaving = false;
    }
  }

  function accepts(event: DragEvent) {
    return (
      options.canEdit() &&
      !!options.getEntity() &&
      canAcceptImageDrag(event.dataTransfer?.types)
    );
  }

  function handleDragEnter(event: DragEvent) {
    if (!accepts(event)) return;
    event.preventDefault();
    dragDepth += 1;
  }

  function handleDragOver(event: DragEvent) {
    if (!accepts(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: DragEvent) {
    if (dragDepth === 0) return;
    dragDepth = Math.max(0, dragDepth - 1);
    // A leave into nothing (outside the window) has no related target.
    if (!event.relatedTarget) dragDepth = 0;
  }

  async function handleDrop(event: DragEvent) {
    dragDepth = 0;
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const source = readDroppedImage(event.dataTransfer);
    if (!source) {
      options.deps.notify(NO_IMAGE_FOUND, "error");
      return;
    }
    await apply(source);
  }

  function ownsPaste(event: ClipboardEvent) {
    if (event.defaultPrevented || isEditableTarget(event.target)) return false;
    if (!options.canEdit() || !options.getEntity()) return false;
    const root = options.getRoot();
    const target = event.target;
    if (root && target instanceof Node && root.contains(target)) return true;
    return isUnfocusedTarget(target) && options.ownsUnfocusedPaste();
  }

  async function handlePaste(event: ClipboardEvent) {
    if (!ownsPaste(event)) return;
    const source = readPastedImage(event.clipboardData);
    // Text that is not an image stays a normal paste.
    if (!source) return;
    event.preventDefault();
    await apply(source);
  }

  $effect(() => {
    const target =
      options.target ?? (typeof window === "undefined" ? null : window);
    if (!target) return;
    const listener = (event: Event) =>
      void handlePaste(event as ClipboardEvent);
    target.addEventListener("paste", listener);
    return () => target.removeEventListener("paste", listener);
  });

  return {
    get isDraggingOver() {
      return isDraggingOver;
    },
    get isSaving() {
      return isSaving;
    },
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handlePaste,
  };
}
