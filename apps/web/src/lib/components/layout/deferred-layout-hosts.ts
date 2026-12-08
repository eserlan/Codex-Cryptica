export async function loadGuestSessionBootstrapOrdered<T>(
  loadGuestBootstrap: () => Promise<unknown>,
  loadGuestSessionComponent: () => Promise<{ default: T }>,
): Promise<T> {
  await loadGuestBootstrap();
  const module = await loadGuestSessionComponent();
  return module.default;
}
