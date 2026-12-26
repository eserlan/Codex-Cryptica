import { tick } from "svelte";

/** How close to the end still counts as reading the latest text. */
const NEAR_BOTTOM_PX = 64;

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

/**
 * Keeps the story scrolled to the newest text while the player is reading the
 * end of it, and leaves them alone once they scroll back.
 */
export class AdventureStoryScroll {
  element = $state<HTMLElement>();
  private pinnedToBottom = true;
  private followingProgrammaticScroll = false;

  constructor(
    getContentVersion: () => string,
    private readonly onProgrammaticScroll: (
      targetTop: number,
      behavior: "auto" | "smooth",
    ) => void = () => {},
  ) {
    $effect.pre(() => {
      // Any player-visible event that can add content below the viewport.
      const _event = getContentVersion();
      if (this.element && this.pinnedToBottom) void this.followLatest();
    });
    $effect(() => {
      const passive = { passive: true };
      window.addEventListener("wheel", this.releaseFollow, passive);
      window.addEventListener("touchstart", this.releaseFollow, passive);
      window.addEventListener("pointerdown", this.handlePointerDown);
      window.addEventListener("keydown", this.handleKeydown);
      return () => {
        window.removeEventListener("wheel", this.releaseFollow);
        window.removeEventListener("touchstart", this.releaseFollow);
        window.removeEventListener("pointerdown", this.handlePointerDown);
        window.removeEventListener("keydown", this.handleKeydown);
      };
    });
  }

  handleScroll = (): void => {
    if (!this.element) return;
    const atBottom = this.isNearBottom(this.element);
    if (this.followingProgrammaticScroll) {
      if (atBottom) this.followingProgrammaticScroll = false;
      return;
    }
    this.pinnedToBottom = atBottom;
  };

  /** A wheel, touch or scroll key inside the story hands control to the player. */
  private releaseFollow = (event: Event): void => {
    if (
      !this.element ||
      !(event.target instanceof Node) ||
      !this.element.contains(event.target)
    ) {
      return;
    }
    this.followingProgrammaticScroll = false;
    this.handleScroll();
  };

  private handleKeydown = (event: KeyboardEvent): void => {
    if (SCROLL_KEYS.has(event.key)) this.releaseFollow(event);
  };

  /** Dragging the scrollbar, which fires no wheel or touch event. */
  private handlePointerDown = (event: PointerEvent): void => {
    const element = this.element;
    if (!element || event.target !== element) return;
    const scrollbarWidth = element.offsetWidth - element.clientWidth;
    if (scrollbarWidth <= 0) return;
    const { left, right } = element.getBoundingClientRect();
    if (
      event.clientX <= left + scrollbarWidth ||
      event.clientX >= right - scrollbarWidth
    ) {
      this.releaseFollow(event);
    }
  };

  get scrollTop(): number {
    return this.element?.scrollTop ?? 0;
  }

  /** Returns to where the player was reading before a panel covered the story. */
  restore = (scrollTop: number): void => {
    if (!this.element) return;
    this.element.scrollTop = scrollTop;
    this.pinnedToBottom = this.isNearBottom(this.element);
  };

  private isNearBottom(element: HTMLElement): boolean {
    return (
      element.scrollHeight - element.scrollTop - element.clientHeight <=
      NEAR_BOTTOM_PX
    );
  }

  /**
   * Opening a long saved story jumps to the latest turn. Animating that far
   * outlasts the header's allowance and reads as the player scrolling down.
   */
  private isFarFromEnd(element: HTMLElement): boolean {
    const { scrollHeight, scrollTop, clientHeight } = element;
    return (
      clientHeight > 0 &&
      scrollHeight - scrollTop - clientHeight > clientHeight * 2
    );
  }

  private async followLatest(): Promise<void> {
    await tick();
    const element = this.element;
    if (!element || !this.pinnedToBottom) return;
    const behavior =
      this.isFarFromEnd(element) ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
    this.followingProgrammaticScroll = behavior === "smooth";
    this.onProgrammaticScroll(element.scrollHeight, behavior);
    element.scrollTo?.({ top: element.scrollHeight, behavior });
  }
}
