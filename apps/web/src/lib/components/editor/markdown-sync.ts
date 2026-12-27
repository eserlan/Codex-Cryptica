export interface MarkdownSyncState {
  lastAppliedContent: string | undefined;
  lastAppliedEditable: boolean | undefined;
  lastAppliedLookup: Map<string, string> | undefined;
  lastEmittedMarkdown: string | undefined;
}

export type MarkdownSyncAction = "none" | "apply-editable" | "apply-readonly";

export interface MarkdownSyncInput {
  content: string;
  editable: boolean;
  entityLookup: Map<string, string>;
}

export function createMarkdownSyncState(): MarkdownSyncState {
  return {
    lastAppliedContent: undefined,
    lastAppliedEditable: undefined,
    lastAppliedLookup: undefined,
    lastEmittedMarkdown: undefined,
  };
}

export function emitMarkdownUpdate(
  state: MarkdownSyncState,
  getMarkdown: () => string,
  onUpdate?: (markdown: string) => void,
): void {
  state.lastEmittedMarkdown = undefined;
  const markdown = getMarkdown();
  state.lastEmittedMarkdown = markdown;
  try {
    onUpdate?.(markdown);
  } catch (err) {
    state.lastEmittedMarkdown = undefined;
    throw err;
  }
}

export function resolveMarkdownSyncAction(
  state: MarkdownSyncState,
  { content, editable, entityLookup }: MarkdownSyncInput,
  getMarkdown: () => string,
): MarkdownSyncAction {
  if (editable) {
    const modeChanged = state.lastAppliedEditable !== true;
    const contentChanged = content !== state.lastAppliedContent;
    if (!modeChanged && !contentChanged) {
      return "none";
    }
    if (
      !modeChanged &&
      state.lastEmittedMarkdown !== undefined &&
      content === state.lastEmittedMarkdown
    ) {
      state.lastEmittedMarkdown = undefined;
      return "none";
    }
    state.lastEmittedMarkdown = undefined;
    return getMarkdown() !== content ? "apply-editable" : "none";
  }

  if (
    content !== state.lastAppliedContent ||
    editable !== state.lastAppliedEditable ||
    entityLookup !== state.lastAppliedLookup
  ) {
    state.lastEmittedMarkdown = undefined;
    return "apply-readonly";
  }

  return "none";
}
