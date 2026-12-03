/**
 * The buttons that lead to Cif, wherever they are: the rail on a computer, the
 * map while it is maximized, and Utilities on a phone (#5459). One list, so the
 * tip chip, focus return and Cif's flight home agree on where he lives.
 */
export const CIF_LAUNCHERS =
  '[data-testid="help-assistant-button"], [data-testid="map-cif-button"], [data-testid="activity-bar-utilities"]';

/** The first of them that is displayed at this width, if any. */
export function visibleCifLauncher(
  selector: string = CIF_LAUNCHERS,
): HTMLElement | null {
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
