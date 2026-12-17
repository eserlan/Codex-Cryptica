import "fake-indexeddb/auto";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";

// Keep browser-facing tests independent of the live, remotely published
// catalogue. Tests that exercise the catalogue loader directly inject fetch.
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string" || input instanceof URL
      ? String(input)
      : input.url;
  if (new URL(url, "http://localhost").pathname === "/api/artwork-catalogue") {
    return Promise.resolve(
      new Response(JSON.stringify({ assets: seedArtwork }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  }
  return nativeFetch(input, init);
}) as typeof globalThis.fetch;

// Fix Worker is not defined in jsdom environment
class MockWorker {
  constructor() {}
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
}

if (typeof window !== "undefined") {
  (window as any).Worker = MockWorker;
}
(global as any).Worker = MockWorker;

// Robust Storage mock that works with vi.spyOn(Storage.prototype, ...)
// Use a WeakMap to store data per Storage instance
const storageData = new WeakMap<any, Map<string, string>>();

const getStore = (instance: any) => {
  if (!storageData.has(instance)) {
    storageData.set(instance, new Map());
  }
  return storageData.get(instance)!;
};

// Ensure Storage class exists
if (typeof Storage === "undefined" || typeof window === "undefined") {
  (global as any).Storage = class Storage {
    get length() {
      return getStore(this).size;
    }
    clear() {
      getStore(this).clear();
    }
    getItem(key: string) {
      // Correctly return null ONLY if key is missing, not if it's an empty string
      const store = getStore(this);
      return store.has(key) ? store.get(key)! : null;
    }
    key(index: number) {
      return Array.from(getStore(this).keys())[index] || null;
    }
    removeItem(key: string) {
      getStore(this).delete(key);
    }
    setItem(key: string, value: string) {
      getStore(this).set(key, String(value));
    }
  };
} else {
  // If Storage exists (e.g. in jsdom), override prototype methods to ensure consistency
  // and remove any shadowed own-properties if they exist.
  Storage.prototype.getItem = function (key: string) {
    const store = getStore(this);
    return store.has(key) ? store.get(key)! : null;
  };
  Storage.prototype.setItem = function (key: string, value: string) {
    getStore(this).set(key, String(value));
  };
  Storage.prototype.removeItem = function (key: string) {
    getStore(this).delete(key);
  };
  Storage.prototype.clear = function () {
    getStore(this).clear();
  };
  Storage.prototype.key = function (index: number) {
    return Array.from(getStore(this).keys())[index] || null;
  };
}

// Create/Ensure localStorage and sessionStorage are proper Storage instances
if (typeof window !== "undefined") {
  const ensureStorage = (name: "localStorage" | "sessionStorage") => {
    let instance = (window as any)[name];
    if (!instance || !(instance instanceof Storage)) {
      instance = Object.create(Storage.prototype);
    } else {
      // Remove own properties that might shadow the prototype
      delete (instance as any).getItem;
      delete (instance as any).setItem;
      delete (instance as any).removeItem;
      delete (instance as any).clear;
      delete (instance as any).key;
    }
    instance = new Proxy(instance, {
      get(target, property, receiver) {
        if (property === "length") return getStore(receiver).size;
        return Reflect.get(target, property, receiver);
      },
    });
    // Always (re)define via Object.defineProperty rather than a plain
    // assignment: newer jsdom versions provide a real Storage instance for
    // window.localStorage/sessionStorage as a getter-only accessor, and a
    // plain assignment would throw ("Cannot set property ... which has only
    // a getter") once that branch is reused instead of created fresh.
    Object.defineProperty(window, name, {
      value: instance,
      writable: true,
      configurable: true,
    });
    return instance;
  };

  const ls = ensureStorage("localStorage");
  const ss = ensureStorage("sessionStorage");
  (global as any).localStorage = ls;
  (global as any).sessionStorage = ss;
} else {
  (global as any).localStorage = new Storage();
  (global as any).sessionStorage = new Storage();
}

// Svelte 5 Runes stub for Vitest
const stateStub = (v: any) => v;
stateStub.snapshot = (v: any) => v;

(global as any).$state = stateStub;
(global as any).$derived = (v: any) => v;
(global as any).$effect = (v: any) => v;
(global as any).$props = (v: any) => v;

if (typeof window !== "undefined") {
  (window as any).$state = stateStub;
  (window as any).$derived = (global as any).$derived;
  (window as any).$effect = (global as any).$effect;
  (window as any).$props = (global as any).$props;
}
