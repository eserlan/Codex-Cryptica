/**
 * Lightweight reactive mirror of Help Assistant (Cif) open/popout state so `/`
 * entry-graph modules (`ActivityBar`) do not statically import `help-engine`.
 */
class HelpUIState {
  isOpen = $state(false);
  popoutConnected = $state(false);
}

export const helpUIState = new HelpUIState();
