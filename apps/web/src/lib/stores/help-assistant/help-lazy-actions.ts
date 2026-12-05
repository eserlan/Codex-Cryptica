/**
 * Lazy wrappers for Help Assistant (Cif) actions so `/` entry-graph modules
 * (`ActivityBar`, `utility-items`) do not statically import `help-engine` or
 * create an import cycle with `help-runtime`.
 */
export async function toggleCifLazy(): Promise<void> {
  const { toggleCif } = await import("./help-runtime");
  toggleCif();
}

export async function openCifLazy(): Promise<void> {
  const { helpAssistant, toggleCif } = await import("./help-runtime");
  if (!helpAssistant.isOpen) toggleCif();
}
