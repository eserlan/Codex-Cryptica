import { describe, expect, it } from "vitest";
import {
  SoloSaveError,
  classifyProvisionError,
  isSafeId,
  isNotFoundError,
} from "./solo-save-model.js";
describe("solo save contracts", () => {
  it("accepts safe ids and rejects traversal and oversized ids", () => {
    expect(isSafeId("solo_1-a")).toBe(true);
    for (const id of ["../vault", "", "a".repeat(161), null])
      expect(isSafeId(id)).toBe(false);
  });
  it("classifies provisioning failures and preserves classified errors", () => {
    const classified = new SoloSaveError("guest-restricted", "Guest");
    expect(classifyProvisionError(classified)).toBe(classified);
    for (const [name, code] of [
      ["QuotaExceededError", "storage-full"],
      ["SecurityError", "storage-permission"],
      ["NotAllowedError", "storage-permission"],
      ["Error", "storage-unavailable"],
    ]) {
      const cause = { name };
      expect(classifyProvisionError(cause)).toMatchObject({ code, cause });
    }
    expect(isNotFoundError({ name: "NotFoundError" })).toBe(true);
    expect(isNotFoundError(null)).toBe(false);
  });
});
