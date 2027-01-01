import type { RequestEnvelope } from "schema";

interface MockNode {
  kind: "directory" | "file";
  content: string;
  lastModified: number;
  children: Map<string, MockNode>;
}

function makeNotFoundError(message: string): Error {
  const err = new Error(message);
  err.name = "NotFoundError";
  return err;
}

export function createMockOpfs() {
  let tick = 10_000;
  const rootNode: MockNode = {
    kind: "directory",
    content: "",
    lastModified: tick,
    children: new Map(),
  };
  const createCalls: Array<{ name: string; create: boolean }> = [];

  const wrapFile = (name: string, node: MockNode): FileSystemFileHandle =>
    ({
      kind: "file",
      name,
      getFile: async () =>
        ({
          name,
          size: new TextEncoder().encode(node.content).byteLength,
          lastModified: node.lastModified,
          text: async () => node.content,
          arrayBuffer: async () =>
            new TextEncoder().encode(node.content).buffer,
        }) as unknown as File,
      createWritable: async () => {
        let buffer = "";
        return {
          write: async (data: string | Blob) => {
            buffer = typeof data === "string" ? data : await data.text();
          },
          close: async () => {
            node.content = buffer;
            node.lastModified = ++tick;
          },
        } as unknown as FileSystemWritableFileStream;
      },
    }) as unknown as FileSystemFileHandle;

  const wrapDir = (name: string, node: MockNode): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      name,
      getDirectoryHandle: async (
        childName: string,
        opts?: FileSystemGetDirectoryOptions,
      ) => {
        const create = Boolean(opts?.create);
        createCalls.push({ name: childName, create });
        let child = node.children.get(childName);
        if (!child) {
          if (!create) {
            throw makeNotFoundError(`Directory not found: ${childName}`);
          }
          child = {
            kind: "directory",
            content: "",
            lastModified: ++tick,
            children: new Map(),
          };
          node.children.set(childName, child);
        }
        return wrapDir(childName, child);
      },
      getFileHandle: async (
        childName: string,
        opts?: FileSystemGetFileOptions,
      ) => {
        const create = Boolean(opts?.create);
        let child = node.children.get(childName);
        if (!child) {
          if (!create) {
            throw makeNotFoundError(`File not found: ${childName}`);
          }
          child = {
            kind: "file",
            content: "",
            lastModified: ++tick,
            children: new Map(),
          };
          node.children.set(childName, child);
        }
        return wrapFile(childName, child);
      },
      removeEntry: async (entryName: string) => {
        if (!node.children.has(entryName)) {
          throw makeNotFoundError(`Missing entry: ${entryName}`);
        }
        node.children.delete(entryName);
      },
      entries: async function* () {
        for (const [k, v] of node.children.entries()) {
          yield [
            k,
            v.kind === "directory" ? wrapDir(k, v) : wrapFile(k, v),
          ] as [string, FileSystemHandle];
        }
      },
    }) as unknown as FileSystemDirectoryHandle;

  const rootHandle = wrapDir("", rootNode);

  const seedFile = (path: string[], content: string, lastModified?: number) => {
    let cur = rootNode;
    for (let i = 0; i < path.length - 1; i++) {
      const seg = path[i];
      let next = cur.children.get(seg);
      if (!next) {
        next = {
          kind: "directory",
          content: "",
          lastModified: ++tick,
          children: new Map(),
        };
        cur.children.set(seg, next);
      }
      cur = next;
    }
    cur.children.set(path[path.length - 1], {
      kind: "file",
      content,
      lastModified: lastModified ?? ++tick,
      children: new Map(),
    });
  };

  const readRaw = (path: string[]): MockNode | undefined => {
    let cur: MockNode | undefined = rootNode;
    for (const seg of path) {
      cur = cur?.children.get(seg);
      if (!cur) return undefined;
    }
    return cur;
  };

  return { rootHandle, rootNode, createCalls, seedFile, readRaw };
}

export function makeEnvelope(vaultId: string): RequestEnvelope {
  const now = Date.now();
  return {
    contractVersion: 2,
    requestId: `req-${vaultId}`,
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: `grant-${vaultId}`,
    vaultId,
    scope: "read_write",
    expectedVaultId: vaultId,
    grantVersion: 1,
    admittedAt: now - 1000,
    expiresAt: now + 60_000,
  };
}
