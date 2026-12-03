export interface ShellNavState {
  isPopup: boolean;
  isMapFullscreen: boolean;
  isZenPopout: boolean;
  isGuidedMode: boolean;
  isMobile: boolean;
}

/**
 * Which navigation surrounds a view. `phone` is the bottom bar and World
 * switcher, `rail` the desktop Activity Bar, and `panels` the side panels they
 * open. Guided Mode hides the desktop rail only: on a phone the bar is the one
 * way around, so it stays, with its panels (#5458).
 */
export function shellNav(state: ShellNavState) {
  const phone = !state.isPopup && !state.isMapFullscreen && !state.isZenPopout;
  const rail = phone && !state.isGuidedMode;
  return { phone, rail, panels: rail || (phone && state.isMobile) };
}
