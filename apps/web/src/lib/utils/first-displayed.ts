/** The first element matching `selector` that is displayed at this width. */
export function firstDisplayed(selector: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  return (
    all.find((el) => {
      if (typeof el.checkVisibility === "function") {
        return el.checkVisibility();
      }

      const style = getComputedStyle(el);
      const bounds = el.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.visibility !== "collapse" &&
        bounds.width > 0 &&
        bounds.height > 0
      );
    }) ?? null
  );
}
