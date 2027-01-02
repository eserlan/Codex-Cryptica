import { normalizeImagePathKey } from "schema";

/**
 * Ids for stored image and map files, shared by cloud backup and publishing.
 *
 * The plain id replaces every unusual character with `_`, so two files can get
 * the same one: `images/my map.png` and `images/my_map.png` (#6602). Only files
 * that really clash get a longer id. Changing any other id would orphan files
 * in existing backups, because each small save prunes ids it does not list.
 */

/** Filesystem-safe id for an asset path; not always unique, see above. */
export function assetIdForPath(path: string): string {
  return path
    .trim()
    .replace(/^(\.\/|\/)/, "")
    .replace(/[^a-zA-Z0-9.-]/g, "_");
}

/** The same file can be written as `./images/a.png` and `images/a.png`. */
const fileKey = (path: string): string =>
  normalizeImagePathKey(path) ?? path.trim();

/**
 * The ending of an id made by `clashIdFor`. No file keeps a plain id that ends
 * like this, so a file cannot be named to take another file's id.
 */
const MADE_ID = /-p[0-9a-f]{14}$/;

/**
 * `folder/file` with no unusual characters. The first `_` in its id is always
 * the slash, so no two of these share an id and they can keep the plain one.
 */
const isPlainPath = (key: string): boolean =>
  /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(key) && !MADE_ID.test(key);

/** cyrb53: a short, stable, non-cryptographic hash that needs no `await`. */
function shortHash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & b) + (a >>> 0);
  return hash.toString(16).padStart(14, "0");
}

/** Publishing refuses ids over 128 characters; the ending takes 16. */
const MAX_PLAIN_PART = 112;

/** The id a file gets when its plain id clashes, or null when it never needs one. */
function clashIdFor(path: string): string | null {
  const key = fileKey(path);
  if (isPlainPath(key)) return null;
  return `${assetIdForPath(key).slice(0, MAX_PLAIN_PART)}-p${shortHash(key)}`;
}

/** Gives each of these files its own id. Pass every file of the vault. */
export function createAssetIds(
  paths: Iterable<string>,
): (path: string) => string {
  const firstFile = new Map<string, string>();
  const clashing = new Set<string>();
  for (const path of paths) {
    const id = assetIdForPath(path);
    const key = fileKey(path);
    const first = firstFile.get(id);
    if (first === undefined) firstFile.set(id, key);
    else if (first !== key) clashing.add(id);
  }
  return (path) => {
    const id = assetIdForPath(path);
    const needsOwnId = clashing.has(id) || MADE_ID.test(id);
    return needsOwnId ? (clashIdFor(path) ?? id) : id;
  };
}

/**
 * Every id these files may be stored under, for the list that decides what a
 * backup keeps. A file changes id when a clash appears or goes away, and its
 * old copy must survive until the next full save has sent the new one.
 */
export function assetIdsToKeep(
  paths: readonly string[],
  stored: ReadonlySet<string>,
): string[] {
  const assetIdOf = createAssetIds(paths);
  const ids = new Set<string>();
  for (const path of paths) {
    ids.add(assetIdForPath(path));
    ids.add(assetIdOf(path));
    const clashId = clashIdFor(path);
    if (clashId && stored.has(clashId)) ids.add(clashId);
  }
  return [...ids];
}

/** Where to look for a file without a file list, most specific id first. */
export function assetIdCandidates(path: string): string[] {
  const clashId = clashIdFor(path);
  return clashId ? [clashId, assetIdForPath(path)] : [assetIdForPath(path)];
}
