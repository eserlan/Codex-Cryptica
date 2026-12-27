import { AdventureFocusViewport } from "./adventure-focus-viewport.svelte.js";
import { AdventureHeaderScroll } from "./adventure-header-scroll.svelte.js";
import { AdventureStoryScroll } from "./adventure-story-scroll.svelte.js";
import {
  AdventureLightboxController,
  setAdventureLightbox,
} from "./artwork/adventure-artwork-lightbox.svelte.js";

export interface AdventurePlayLayoutOptions {
  sessionId: string | null;
  /** Changes whenever the story gains something the player can see. */
  contentVersion: string;
  /** False until there is a story to scroll. */
  hasStory: boolean;
  headerForceVisible: boolean;
  headerPaused: boolean;
  hasOpenOverlay: () => boolean;
}

/**
 * Viewport, keyboard, story-follow and collapsing-header behaviour shared by
 * `/adventure` and `/play/solo`. Create it while the owning component
 * initialises, then hand it to `AdventurePlayShell`.
 */
export class AdventurePlayLayout {
  readonly viewport: AdventureFocusViewport;
  readonly lightbox = setAdventureLightbox(new AdventureLightboxController());
  readonly header: AdventureHeaderScroll;
  readonly story: AdventureStoryScroll;

  constructor(
    getOptions: () => AdventurePlayLayoutOptions,
    createViewport: () => AdventureFocusViewport = () =>
      new AdventureFocusViewport(),
  ) {
    this.viewport = createViewport();
    const { keyboard } = this.viewport;
    this.header = new AdventureHeaderScroll(() => {
      const options = getOptions();
      return {
        enabled: this.viewport.phone && options.hasStory,
        sessionId: options.sessionId,
        forceVisible: options.headerForceVisible,
        paused: options.headerPaused || this.lightbox.show,
        hasOpenOverlay: options.hasOpenOverlay,
        contentVersion: options.contentVersion,
        keyboardVersion: `${keyboard.keyboardOpen ? "1" : "0"}:${keyboard.visibleHeight}:${keyboard.offsetTop}:${keyboard.inset}`,
      };
    });
    this.story = new AdventureStoryScroll(
      () => getOptions().contentVersion,
      this.header.markProgrammaticScroll,
    );
    $effect(() => {
      this.header.viewportElement = this.story.element;
      return () => (this.header.viewportElement = undefined);
    });
  }
}
