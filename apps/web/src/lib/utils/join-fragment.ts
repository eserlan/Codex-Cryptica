interface JoinWindow {
  __codexTakeJoinFragment?: () => string | null;
  location: { hash: string; pathname: string; search: string };
  history: {
    state: unknown;
    replaceState: (state: unknown, title: string, url: string) => void;
  };
}

/**
 * The group link's fragment, once. `app.html` takes it and clears it from the
 * address bar before anything else runs; without that script (unit tests) the
 * fragment is read from `location` and cleared the same way.
 */
export function takeJoinFragment(
  windowRef: JoinWindow = window as unknown as JoinWindow,
): string | null {
  const take = windowRef.__codexTakeJoinFragment;
  if (typeof take === "function") return take();
  const { hash, pathname, search } = windowRef.location;
  if (hash)
    windowRef.history.replaceState(
      windowRef.history.state,
      "",
      pathname + search,
    );
  return hash || null;
}
