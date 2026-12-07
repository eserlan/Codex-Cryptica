export interface ShellNavState {
  isPopup: boolean;
  isMapFullscreen: boolean;
  isZenPopout: boolean;
  isColdWelcome?: boolean;
  isGuidedMode: boolean;
  isMobile: boolean;
}

export interface ColdWelcomeState {
  pathname: string;
  basePath?: string;
  isLandingPageVisible: boolean;
  isGuestMode: boolean;
  isBuilding: boolean;
  hasDemoParam: boolean;
}

/**
 * Whether the root `/` route is currently showing the cold welcome screen
 * (before a vault is opened or a demo/guest session starts). When true, the
 * app shell hides dead workspace chrome (AppHeader, ShellNav, WorldSwitcher)
 * and renders a slim minimal brand bar instead (#5620).
 */
export function isColdWelcomeVisible(state: ColdWelcomeState): boolean {
  if (!state.isLandingPageVisible) return false;
  if (state.isGuestMode) return false;
  if (!state.isBuilding && state.hasDemoParam) return false;

  const base = state.basePath ?? "";
  const normalizedPath =
    base && state.pathname.startsWith(base)
      ? state.pathname.slice(base.length) || "/"
      : state.pathname || "/";
  return normalizedPath === "/";
}

/**
 * Which navigation surrounds a view. `phone` is the bottom bar and World
 * switcher, `rail` the desktop Activity Bar, and `panels` the side panels they
 * open. Guided Mode hides the desktop rail only: on a phone the bar is the one
 * way around, so it stays, with its panels (#5458).
 */
export function shellNav(state: ShellNavState) {
  const phone =
    !state.isPopup &&
    !state.isMapFullscreen &&
    !state.isZenPopout &&
    !state.isColdWelcome;
  const rail = phone && !state.isGuidedMode;
  return { phone, rail, panels: rail || (phone && state.isMobile) };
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
