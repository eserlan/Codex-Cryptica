import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyStorageError,
  formatImportPageStagingError,
  formatImportStorageError,
  formatStagingStorageError,
  readPendingStorageSafe,
  strictLocalStorage,
  writePendingStorage,
} from "./storage-errors";

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  vi.restoreAllMocks();
});

describe("classifyStorageError", () => {
  it("classifies QuotaExceededError and legacy quota codes/names as quota_exceeded", () => {
    expect(
      classifyStorageError(new DOMException("full", "QuotaExceededError")),
    ).toBe("quota_exceeded");
    expect(
      classifyStorageError(
        new DOMException("full", "NS_ERROR_DOM_QUOTA_REACHED"),
      ),
    ).toBe("quota_exceeded");
    expect(classifyStorageError({ name: "DOMException", code: 22 })).toBe(
      "quota_exceeded",
    );
    expect(classifyStorageError({ name: "DOMException", code: 1014 })).toBe(
      "quota_exceeded",
    );
    expect(
      classifyStorageError(
        new Error("wrapped", {
          cause: new DOMException("full", "QuotaExceededError"),
        }),
      ),
    ).toBe("quota_exceeded");
  });

  it("classifies SecurityError and NotAllowedError as storage_blocked", () => {
    expect(
      classifyStorageError(new DOMException("blocked", "SecurityError")),
    ).toBe("storage_blocked");
    expect(
      classifyStorageError(new DOMException("denied", "NotAllowedError")),
    ).toBe("storage_blocked");
    expect(
      classifyStorageError(
        new Error("wrapped", {
          cause: new DOMException("blocked", "SecurityError"),
        }),
      ),
    ).toBe("storage_blocked");
  });

  it("returns unknown for unrelated errors", () => {
    expect(classifyStorageError(new Error("network down"))).toBe("unknown");
    expect(classifyStorageError(null)).toBe("unknown");
  });
});

describe("strictLocalStorage & writePendingStorage", () => {
  it("throws SecurityError when localStorage is unavailable or getter throws", () => {
    Object.defineProperty(globalThis, "localStorage", {
      value: undefined,
      configurable: true,
    });
    expect(() => writePendingStorage("k", "v")).toThrow();
    try {
      strictLocalStorage.getItem("k");
    } catch (err) {
      expect(classifyStorageError(err)).toBe("storage_blocked");
    }

    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new DOMException("Access denied", "SecurityError");
      },
      configurable: true,
    });
    expect(() => strictLocalStorage.setItem("k", "v")).toThrow();
    expect(readPendingStorageSafe("k")).toBeNull();
  });

  it("propagates QuotaExceededError from setItem without masking it", () => {
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: () => null,
        setItem: () => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        },
        removeItem: () => {},
      },
      configurable: true,
    });

    let caught: unknown;
    try {
      writePendingStorage("k", "v");
    } catch (err) {
      caught = err;
    }
    expect(classifyStorageError(caught)).toBe("quota_exceeded");
  });

  it("reads the staged value when storage is accessible", () => {
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => (key === "k" ? "staged-json" : null),
        setItem: () => {},
        removeItem: () => {},
      },
      configurable: true,
    });
    expect(readPendingStorageSafe("k")).toBe("staged-json");
    expect(readPendingStorageSafe("missing")).toBeNull();
  });
});

describe("storage error formatting", () => {
  it("produces distinct user-facing messages for storage full vs blocked", () => {
    const fullSingle = formatStagingStorageError("quota_exceeded");
    const blockedSingle = formatStagingStorageError("storage_blocked");
    expect(fullSingle).not.toBe(blockedSingle);
    expect(fullSingle).toContain("full");
    expect(blockedSingle).toContain("blocked");

    const fullHub = formatStagingStorageError("quota_exceeded", {
      isHubBatch: true,
    });
    const blockedHub = formatStagingStorageError("storage_blocked", {
      isHubBatch: true,
    });
    expect(fullHub).not.toBe(blockedHub);
    expect(fullHub).toContain("full");
    expect(blockedHub).toContain("blocked");

    expect(formatImportPageStagingError("quota_exceeded")).toContain("full");
    expect(formatImportPageStagingError("storage_blocked")).toContain(
      "blocked",
    );

    expect(formatImportStorageError("quota_exceeded")).toContain("full");
    expect(formatImportStorageError("storage_blocked")).toContain("blocked");
    expect(formatImportStorageError("unknown", "custom failure")).toBe(
      "custom failure",
    );
    expect(formatImportStorageError("unknown")).toContain("Import failed");
  });
});
