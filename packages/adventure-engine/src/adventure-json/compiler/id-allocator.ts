const PACKAGE_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

/** Pure deterministic 32-bit FNV-1a hash encoded as 8 lowercase hex characters. */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Deterministic slug with FNV-1a fallback when ASCII characters are sparse. */
function slugifyIdPart(raw: string, maxLen = 40): string {
  const normalized = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  if (normalized.length >= 2) {
    return normalized.slice(0, maxLen).replace(/-+$/g, "") || fnv1aHex(raw);
  }
  return fnv1aHex(raw || "item");
}

/** Normalize a package-level ID to `/^[a-zA-Z0-9_-]{3,64}$/`. */
export function normalizePackageId(
  raw: string | undefined,
  fallbackTitle: string,
): string {
  const candidate = raw?.trim();
  if (candidate && PACKAGE_ID_RE.test(candidate)) {
    return candidate;
  }
  const slug = slugifyIdPart(candidate || fallbackTitle, 64);
  if (PACKAGE_ID_RE.test(slug)) {
    return slug;
  }
  return `adv-${fnv1aHex(candidate || fallbackTitle)}`;
}

/** Normalize a display name for case- and whitespace-insensitive lookups. */
export function normalizeLookupName(raw: string | undefined): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^['"`]+|['"`.,:;!?]+$/g, "")
    .replace(/\s+/g, " ");
}

/** Allocates globally unique entity IDs across all 11 AdventureJsonV1 collections. */
export class ScopedIdAllocator {
  private readonly used = new Set<string>();
  private readonly nextSuffix = new Map<string, number>();

  allocate(prefix: string, rawLabel: string): string {
    const cleanPrefix = prefix.endsWith("-") ? prefix : `${prefix}-`;
    const maxBody = Math.max(8, 60 - cleanPrefix.length);
    const base = `${cleanPrefix}${slugifyIdPart(rawLabel || "item", maxBody)}`;
    const initial = base.slice(0, 64);
    if (!this.used.has(initial)) {
      this.used.add(initial);
      this.nextSuffix.set(initial, 2);
      return initial;
    }
    let suffix = this.nextSuffix.get(initial) ?? 2;
    let candidate: string;
    do {
      const tag = `-${suffix++}`;
      candidate = `${base.slice(0, 64 - tag.length)}${tag}`;
    } while (this.used.has(candidate));
    this.nextSuffix.set(initial, suffix);
    this.used.add(candidate);
    return candidate;
  }
}

/** Case-insensitive lookup index preventing self-references before emission. */
export class NameIndex {
  private readonly locations = new Map<string, string>();
  private readonly actors = new Map<string, string>();
  private readonly factions = new Map<string, string>();
  private readonly scenes = new Map<string, string>();
  private readonly anyEntities = new Map<string, string>();

  private register(
    bucket: Map<string, string>,
    nameOrId: string | undefined,
    compiledId: string,
  ): void {
    const key = normalizeLookupName(nameOrId);
    if (!key) return;
    if (!bucket.has(key)) bucket.set(key, compiledId);
    if (!this.anyEntities.has(key)) this.anyEntities.set(key, compiledId);
    const strippedArticle = key.replace(/^(?:the|a|an)\s+/, "");
    if (strippedArticle && strippedArticle !== key) {
      if (!bucket.has(strippedArticle)) bucket.set(strippedArticle, compiledId);
      if (!this.anyEntities.has(strippedArticle)) {
        this.anyEntities.set(strippedArticle, compiledId);
      }
    }
  }

  addLocation(name: string, compiledId: string, sourceId?: string): void {
    this.register(this.locations, name, compiledId);
    if (sourceId) this.register(this.locations, sourceId, compiledId);
  }

  addActor(name: string, compiledId: string, sourceId?: string): void {
    this.register(this.actors, name, compiledId);
    if (sourceId) this.register(this.actors, sourceId, compiledId);
  }

  addFaction(name: string, compiledId: string): void {
    this.register(this.factions, name, compiledId);
  }

  addScene(name: string, compiledId: string, sourceId?: string): void {
    this.register(this.scenes, name, compiledId);
    if (sourceId) this.register(this.scenes, sourceId, compiledId);
  }

  addEntity(name: string, compiledId: string, sourceId?: string): void {
    this.register(this.anyEntities, name, compiledId);
    if (sourceId) this.register(this.anyEntities, sourceId, compiledId);
  }

  private resolveFrom(
    bucket: Map<string, string>,
    raw: string | undefined,
    selfId?: string,
  ): string | undefined {
    const key = normalizeLookupName(raw);
    if (!key) return undefined;
    const hit =
      bucket.get(key) ?? bucket.get(key.replace(/^(?:the|a|an)\s+/, ""));
    if (!hit || hit === selfId) return undefined;
    return hit;
  }

  resolveLocationId(
    raw: string | undefined,
    selfId?: string,
  ): string | undefined {
    return this.resolveFrom(this.locations, raw, selfId);
  }

  resolveActorId(raw: string | undefined, selfId?: string): string | undefined {
    return this.resolveFrom(this.actors, raw, selfId);
  }

  resolveFactionId(
    raw: string | undefined,
    selfId?: string,
  ): string | undefined {
    return this.resolveFrom(this.factions, raw, selfId);
  }

  resolveAnyEntityId(
    raw: string | undefined,
    selfId?: string,
  ): string | undefined {
    return this.resolveFrom(this.anyEntities, raw, selfId);
  }
}
