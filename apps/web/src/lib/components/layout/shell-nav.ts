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
 * open. Both stay mounted in Guided Mode (#5458, #5622): the desktop rail
 * renders a short, text-labelled core set instead of disappearing, and side
 * panels remain reachable from it.
 */
export function shellNav(state: ShellNavState) {
  const visible =
    !state.isPopup && !state.isMapFullscreen && !state.isZenPopout;
  return { phone: visible, rail: visible, panels: visible };
}

export interface MapShellState {
  pathname: string;
  vttEnabled: boolean;
  maximized: boolean;
  isGuest: boolean;
}

/**
 * Whether the map drops the header, navigation and footer. A GM hides them by
 * choice, in a session or out of it (#5462). A VTT session still takes the
 * whole screen for guests and for the initiative pop-out window.
 */
export function isMapFullscreen(state: MapShellState): boolean {
  if (!state.pathname.startsWith("/map")) return false;
  if (state.maximized) return true;
  const popout = state.pathname.endsWith("/map/initiative");
  return state.vttEnabled && (state.isGuest || popout);
}
