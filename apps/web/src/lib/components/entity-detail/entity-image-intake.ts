import { extractImageFilesFromClipboardData } from "#lib/components/canvas/hooks/use-canvas-file-import.svelte.js";

/**
 * Where an image dropped or pasted onto an open entity comes from:
 * - `file`: a file from the desktop, or image bytes on the clipboard;
 * - `url`: a web image dragged from another tab or a copied image address;
 * - `internal`: an image the Oracle generated in this app.
 */
export type EntityImageSource =
  | { kind: "file"; file: File }
  | { kind: "url"; url: string }
  | { kind: "internal"; id: string };

const INTERNAL_IMAGE_TYPE = "application/codex-image-id";

/** App drags (entities, map tiles) that must keep their own drop handling. */
const OTHER_APP_DRAG = /^application\/(x-)?codex-/;

const WEB_URL = /^https?:\/\//i;
const DATA_IMAGE_URL = /^data:image\/[a-z0-9.+-]+(;[^,]*)?,/i;
const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(?:[?#]|$)/i;

/**
 * Whether a drag over the entity looks like an image we can take. During
 * `dragover` only the types are readable, so this is a cheap first check;
 * `readDroppedImage` decides on drop.
 */
export function canAcceptImageDrag(types: readonly string[] | undefined) {
  if (!types) return false;
  if (types.includes(INTERNAL_IMAGE_TYPE)) return true;
  if (types.some((type) => OTHER_APP_DRAG.test(type))) return false;
  return types.includes("Files") || types.includes("text/uri-list");
}

/** The first `<img src>` in an HTML fragment, as browsers put on image drags. */
export function imageUrlFromHtml(html: string): string | null {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const src = doc.querySelector("img[src]")?.getAttribute("src")?.trim();
  return src && isUsableImageUrl(src) ? src : null;
}

function isUsableImageUrl(url: string) {
  return WEB_URL.test(url) || DATA_IMAGE_URL.test(url);
}

/** A URL that names an image by itself, without page markup around it. */
export function looksLikeImageUrl(url: string) {
  const trimmed = url.trim();
  if (DATA_IMAGE_URL.test(trimmed)) return true;
  if (!WEB_URL.test(trimmed)) return false;
  try {
    return IMAGE_PATH.test(new URL(trimmed).pathname);
  } catch {
    return false;
  }
}

function firstUri(uriList: string) {
  return (
    uriList
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#")) ?? ""
  );
}

/** Reads the image from a drop: Oracle image, file, `<img>` markup, then link. */
export function readDroppedImage(
  data: DataTransfer | null,
): EntityImageSource | null {
  if (!data) return null;
  const internalId = data.getData(INTERNAL_IMAGE_TYPE);
  if (internalId) return { kind: "internal", id: internalId };

  const [file] = Array.from(data.files ?? []);
  if (file) return { kind: "file", file };

  const fromHtml = imageUrlFromHtml(data.getData("text/html"));
  if (fromHtml) return { kind: "url", url: fromHtml };

  const uri = firstUri(data.getData("text/uri-list"));
  if (uri && looksLikeImageUrl(uri)) return { kind: "url", url: uri };
  return null;
}

/** Reads the image from a paste: image bytes, `<img>` markup, then an image address. */
export function readPastedImage(
  data: DataTransfer | null,
): EntityImageSource | null {
  if (!data) return null;
  const [file] = extractImageFilesFromClipboardData(data);
  if (file) return { kind: "file", file };

  const fromHtml = imageUrlFromHtml(data.getData("text/html"));
  if (fromHtml) return { kind: "url", url: fromHtml };

  const text = data.getData("text/plain").trim();
  if (text && !/\s/.test(text) && looksLikeImageUrl(text)) {
    return { kind: "url", url: text };
  }
  return null;
}

/** Turns a `data:image/...` URL into a file the vault can convert and store. */
export function dataUrlToFile(dataUrl: string, name = "pasted-image") {
  const match =
    /^data:(image\/[a-z0-9.+-]+)((?:;[^,;]+)*?)(;base64)?,(.*)$/is.exec(
      dataUrl.trim(),
    );
  if (!match) return null;
  const [, mimeType, , base64, payload] = match;
  let bytes: Uint8Array;
  try {
    if (base64) {
      const binary = atob(payload);
      bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(payload));
    }
  } catch {
    return null;
  }
  const extension = mimeType.split("/")[1]?.split("+")[0] || "png";
  return new File([bytes as BlobPart], `${name}.${extension}`, {
    type: mimeType,
  });
}

/** Whether a paste should be left to the field the person is typing in. */
export function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable === true
  );
}

export interface ApplyEntityImageDeps {
  /** Saves image bytes on the entity (checks the type, notifies on failure). */
  saveFile: (
    entityId: string,
    file: File,
  ) => Promise<{ ok: true; image: string } | { ok: false; error: string }>;
  /** Links a web image; the vault copies it in when the host allows. */
  linkUrl: (entityId: string, url: string) => Promise<unknown>;
  /** Bytes of an image generated in the app, if it is still there. */
  getInternalImage: (id: string) => Blob | undefined;
  notify: (message: string, type: "success" | "info" | "error") => void;
}

export const NO_IMAGE_FOUND =
  "No image found. Drag the picture itself, or save it and drop the file.";

/** Image bytes for a data image or an Oracle image; null (with a notice) if unreadable. */
function fileFromSource(
  source: Exclude<EntityImageSource, { kind: "file" }>,
  deps: ApplyEntityImageDeps,
): File | null {
  if (source.kind === "url") {
    const file = dataUrlToFile(source.url);
    if (!file) deps.notify(NO_IMAGE_FOUND, "error");
    return file;
  }
  const blob = deps.getInternalImage(source.id);
  if (!blob) {
    deps.notify("That image is no longer available.", "error");
    return null;
  }
  if (blob instanceof File) return blob;
  const type = blob.type || "image/png";
  return new File([blob], `oracle-image.${type.split("/")[1] || "png"}`, {
    type,
  });
}

async function linkWebImage(
  entityId: string,
  url: string,
  deps: ApplyEntityImageDeps,
): Promise<string | null> {
  try {
    const updated = await deps.linkUrl(entityId, url);
    if (updated === false) throw new Error("The entity no longer exists.");
    return url;
  } catch {
    deps.notify("Failed to save image. Please try again.", "error");
    return null;
  }
}

/** Sets the image from a drop or paste on the entity; returns the new image path. */
export async function applyEntityImageSource(
  entityId: string,
  source: EntityImageSource,
  deps: ApplyEntityImageDeps,
): Promise<string | null> {
  if (source.kind === "url" && !DATA_IMAGE_URL.test(source.url)) {
    return linkWebImage(entityId, source.url, deps);
  }
  const file =
    source.kind === "file" ? source.file : fileFromSource(source, deps);
  if (!file) return null;
  const result = await deps.saveFile(entityId, file);
  return result.ok ? result.image : null;
}
