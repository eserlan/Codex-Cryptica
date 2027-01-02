# Post-#6856 Review Invariants

Reference patterns for the four defect classes that drove multi-round reviews after PR #6856 (`bf468b06`). Apply these whenever a diff touches cross-context locks/channels, multi-stage async resource lifetimes, storage-path derivation, or user-facing limits and formats.

---

## 1. Cross-Context Critical Sections & Fail-Closed Coordination

- **Rule**: Lock the entire `read -> plan/validate -> write` span across every writer to a shared key across `Window <-> second tab <-> Service Worker <-> Web Worker`. When `navigator.locks` or `BroadcastChannel` is unavailable or throws, fail closed (`throw` / reject, return `"unknown"`, or delegate to a durable cross-tab lock such as `withIndexedDbLock`). Never fall back to a module-local `Map` or claim lock freedom (`false`, `"free"`, `"not-held"`, `{ held: false }`).
- **Mechanical gate**: `scripts/check-concurrency-patterns.mjs` (runs in `bun run lint:changed`) flags `lock-map-fallback`, `locks-fail-open`, and `broadcast-channel-fail-open` on changed production lines. Annotate verified single-tab cases only with `// cross-context-fallback-ok: <reason>` or `// ui-check-ignore: <reason>` (non-empty reason required).

### Anti-pattern

```ts
const fallbackLocks = new Map<string, Promise<void>>(); // lock-map-fallback

export async function withVaultWriteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (!navigator?.locks?.request) {
    return fn(); // locks-fail-open: unserialised across tabs/workers
  }
  return navigator.locks.request(key, fn);
}

export async function probeTabOwner(name: string): Promise<"held" | "free" | "unknown"> {
  if (typeof BroadcastChannel === "undefined") {
    return "free"; // broadcast-channel-fail-open: asserts no other tab holds it
  }
  ...
}
```

### Preferred pattern

```ts
export async function withVaultWriteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks?.request) {
    throw new Error("Cross-context Web Locks unavailable; refusing unlocked write.");
  }
  return navigator.locks.request(key, async () => {
    // Full read -> plan/validate -> write span executes inside the lock
    return await fn();
  });
}

export async function probeTabOwner(name: string): Promise<"held" | "free" | "unknown"> {
  if (typeof BroadcastChannel === "undefined") return "unknown";
  try {
    ...
  } catch {
    return "unknown";
  }
}
```

### Adversarial tests

- Stub `navigator.locks` to `undefined` and make `navigator.locks.request` reject: assert `withVaultWriteLock` rejects without invoking `fn()` (and without mutating state).
- Stub `BroadcastChannel` to `undefined` and throw on `new BroadcastChannel(...)`: assert the probe returns `"unknown"` rather than `"free"` or `false`, and callers treat `"unknown"` as fail-closed.
- Simulate two concurrent writers racing `read -> plan -> write`: assert the second writer observes the first writer's committed state rather than overwriting it.

---

## 2. Multi-Stage Async Buffer & Capacity Lifetimes

- **Rule**: Attach **one continuous** cancellation, byte-zeroing, and slot-capacity handle from acquisition across every `await` to a terminal `finally` block (covering rejections, aborts, and early returns). Do not patch individual `await`s piecemeal.

### Anti-pattern

```ts
async function uploadEncryptedChunk(bytes: Uint8Array, signal: AbortSignal) {
  await reserveSlot();
  const cipher = await encrypt(bytes); // If this rejects or aborts, slot leaks & bytes stay unzeroed
  if (signal.aborted) {
    bytes.fill(0);
    return; // Slot still leaked!
  }
  await upload(cipher, { signal });
  bytes.fill(0);
  releaseSlot();
}
```

### Preferred pattern

```ts
async function uploadEncryptedChunk(bytes: Uint8Array, signal: AbortSignal) {
  const lease = acquireCapacityLease();
  let cipher: Uint8Array | undefined;
  try {
    signal.throwIfAborted();
    cipher = await encrypt(bytes, { signal });
    signal.throwIfAborted();
    await upload(cipher, { signal });
  } finally {
    cipher?.fill(0);
    bytes.fill(0);
    lease.release(); // Runs once across every normal, throw, abort, and early-return path
  }
}
```

### Adversarial tests

- Abort or reject at **each** `await` boundary (before encryption, during encryption, during upload, and on persistence failure) and assert:
  1. Sensitive input/intermediate buffers are zeroed (`every(b => b === 0)`).
  2. Capacity/slot counters return to exact baseline (`0` leaked leases), and repeated `lease.release()` calls are idempotent.
  3. Post-abort continuation does not write partial outputs.

---

## 3. Injective (Collision-Free) Storage-Path Encoding

- **Rule**: Never derive storage keys, OPFS filenames, or cache paths solely by lossy character replacement (stripping punctuation, collapsing separators to `_` or `-`, or lowercasing). Append a deterministic collision-free hash suffix (e.g. truncated SHA-256) or use reversible escaping (e.g. percent/hex encoding).

### Anti-pattern

```ts
// Collision: "Wolf/Den" and "Wolf_Den" (or "A:B" and "A B") map to "wolf-den" / "a-b"
export function packageFilename(id: string): string {
  return `${id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
}
```

### Preferred pattern

```ts
export async function packageStoragePath(id: string): Promise<string> {
  const slug =
    id
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "item";
  const digest = await sha256Hex(id); // Hash computed over exact, unnormalised input
  return `${slug}-${digest.slice(0, 16)}.json`;
}
```

### Adversarial tests

- Pick at least two distinct inputs that collide under lossy normalisation (for example `"Hero/1"` vs `"Hero_1"`, `"Camp: North"` vs `"camp-north"`, and `"NPC"` vs `"npc"` where case is distinct) and assert their derived storage paths are distinct and reading/writing one never overwrites or returns the other.

---

## 4. Code <-> Help Limit & Format Parity

- **Rule**: Whenever changing numeric limits, `<` vs `<=` boundary semantics, accepted MIME types, file extensions, or user-facing refusal reasons, search `apps/web/src/lib/content/help/` (`rg`) and update matching Help copy (and `packages/help-engine` / `FEATURE_REGISTRY` if applicable) in the same PR.
- **Test coupling**: `scripts/test-changed.mjs` automatically runs all `packages/help-engine/tests/*.test.ts` files and `apps/web/src/lib/content/help-registry.test.ts` whenever any file under `apps/web/src/lib/content/help/` changes.

### Anti-pattern

- Tightening an upload cap from `<= 10 MB` to `< 10 MB`, lowering an item cap from `50` to `25`, or rejecting `.webp` while `apps/web/src/lib/content/help/*.md` still documents the previous limit or format.

### Preferred pattern

1. Search `apps/web/src/lib/content/help/` for the limit, format list, or refusal phrase before committing.
2. Update Help copy alongside the code change so boundary wording (`up to N` = `<= N`, `fewer than N` = `< N`) matches the exact comparison operator in code.

### Adversarial tests

- Assert exact boundary behaviour at `limit - 1`, `limit`, and `limit + 1` matching the `<` or `<=` contract stated in Help, and verify `bun run test:changed` passes the Help corpus and registry tests when Help files are updated.
