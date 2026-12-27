import { describe, expect, it, vi } from "vitest";
import { OracleShellFacade } from "./shell-facade.svelte";

function createMockOracle(overrides: Record<string, unknown> = {}) {
  return {
    init: vi.fn().mockResolvedValue(undefined),
    undo: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as any;
}

describe("OracleShellFacade", () => {
  it("starts closed with empty prompt state and no loaded oracle", () => {
    const shell = new OracleShellFacade({
      loadOracleModule: vi.fn(),
      notify: vi.fn(),
    });

    expect(shell.isOpen).toBe(false);
    expect(shell.isModal).toBe(false);
    expect(shell.pendingPrompt).toBeNull();
    expect(shell.loadError).toBeNull();
    expect(shell.isLoadingOracle).toBe(false);
    expect(shell.getLoadedOracle()).toBeNull();
  });

  it("deduplicates concurrent loadOracle calls (single-flight) and caches the instance", async () => {
    const mockOracle = createMockOracle();
    let resolveLoad!: (value: any) => void;
    const loadOracleModule = vi.fn(
      () =>
        new Promise<any>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const shell = new OracleShellFacade({
      loadOracleModule,
      notify: vi.fn(),
    });

    const first = shell.loadOracle();
    const second = shell.loadOracle();
    expect(first).toBe(second);
    expect(shell.isLoadingOracle).toBe(true);

    await Promise.resolve();
    expect(loadOracleModule).toHaveBeenCalledTimes(1);

    resolveLoad(mockOracle);
    await expect(Promise.all([first, second])).resolves.toEqual([
      mockOracle,
      mockOracle,
    ]);
    expect(shell.isLoadingOracle).toBe(false);
    expect(shell.loadError).toBeNull();
    expect(shell.getLoadedOracle()).toBe(mockOracle);

    await expect(shell.loadOracle()).resolves.toBe(mockOracle);
    expect(loadOracleModule).toHaveBeenCalledTimes(1);
  });

  it("clears the single-flight promise and notifies on rejection so subsequent calls retry cleanly", async () => {
    const mockOracle = createMockOracle();
    const notify = vi.fn();
    const loadOracleModule = vi
      .fn()
      .mockRejectedValueOnce(new Error("chunk failed"))
      .mockResolvedValueOnce(mockOracle);

    const shell = new OracleShellFacade({
      loadOracleModule,
      notify,
    });

    await expect(shell.loadOracle()).rejects.toThrow("chunk failed");
    expect(shell.isLoadingOracle).toBe(false);
    expect(shell.loadError).toBe("chunk failed");
    expect(shell.getLoadedOracle()).toBeNull();
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Could not load Lore Oracle"),
      "error",
    );

    await expect(shell.loadOracle()).resolves.toBe(mockOracle);
    expect(loadOracleModule).toHaveBeenCalledTimes(2);
    expect(shell.loadError).toBeNull();
    expect(shell.getLoadedOracle()).toBe(mockOracle);
  });

  it("clears the cached promise on synchronous throw or empty module result", async () => {
    const notify = vi.fn();
    const mockOracle = createMockOracle();
    const loadOracleModule = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("sync boom");
      })
      .mockResolvedValueOnce(undefined as any)
      .mockResolvedValueOnce(mockOracle);

    const shell = new OracleShellFacade({ loadOracleModule, notify });

    await expect(shell.loadOracle()).rejects.toThrow("sync boom");
    await expect(shell.loadOracle()).rejects.toThrow(/failed to initialize/);
    await expect(shell.loadOracle()).resolves.toBe(mockOracle);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("updates open/modal state synchronously and initializes oracle on open, toggle, and toggleModal", async () => {
    const mockOracle = createMockOracle();
    const loadOracleModule = vi.fn().mockResolvedValue(mockOracle);
    const shell = new OracleShellFacade({
      loadOracleModule,
      notify: vi.fn(),
    });

    shell.open(true);
    expect(shell.isOpen).toBe(true);
    expect(shell.isModal).toBe(true);
    await vi.waitFor(() => {
      expect(mockOracle.init).toHaveBeenCalledTimes(1);
    });

    shell.close();
    expect(shell.isOpen).toBe(false);
    expect(shell.isModal).toBe(false);

    shell.toggle();
    expect(shell.isOpen).toBe(true);
    await vi.waitFor(() => {
      expect(mockOracle.init).toHaveBeenCalledTimes(2);
    });

    shell.toggle();
    expect(shell.isOpen).toBe(false);

    shell.toggleModal();
    expect(shell.isModal).toBe(true);
    expect(shell.isOpen).toBe(true);
  });

  it("trims and consumes pendingPrompt synchronously before Oracle loads", () => {
    const shell = new OracleShellFacade({
      loadOracleModule: vi.fn(),
      notify: vi.fn(),
    });

    shell.setPendingPrompt("  What lurks below?  ");
    expect(shell.pendingPrompt).toBe("What lurks below?");
    expect(shell.takePendingPrompt()).toBe("What lurks below?");
    expect(shell.pendingPrompt).toBeNull();
    expect(shell.takePendingPrompt()).toBeNull();

    shell.setPendingPrompt("   ");
    expect(shell.pendingPrompt).toBeNull();
  });

  it("loads Oracle and delegates undo(), and retries cleanly if the first undo load fails", async () => {
    const mockOracle = createMockOracle();
    const notify = vi.fn();
    const loadOracleModule = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(mockOracle);

    const shell = new OracleShellFacade({ loadOracleModule, notify });

    // First Ctrl+Z fails gracefully and notifies
    await expect(shell.undo()).resolves.toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(mockOracle.undo).not.toHaveBeenCalled();

    // Second Ctrl+Z retries and executes undo
    await expect(shell.undo()).resolves.toBeUndefined();
    expect(loadOracleModule).toHaveBeenCalledTimes(2);
    expect(mockOracle.undo).toHaveBeenCalledTimes(1);
  });

  it("rejects stale in-flight loads if resetForTests() runs mid-flight", async () => {
    let resolveLoad!: (value: any) => void;
    const notify = vi.fn();
    const shell = new OracleShellFacade({
      loadOracleModule: () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
      notify,
    });

    const pending = shell.loadOracle();
    await Promise.resolve();
    shell.resetForTests();
    resolveLoad(createMockOracle());

    await expect(pending).rejects.toThrow(/superseded/);
    expect(shell.getLoadedOracle()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });
});
