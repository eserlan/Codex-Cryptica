import type {
  AcceptedImageTransferMimeType,
  EntityImageRole,
  MapReadErrorCode,
  PreviewImageMimeType,
  RequestEnvelope,
  VaultGrantScope,
} from "schema";
import type { CreateRecord } from "./creations";
import type { EdgeRef } from "./edges";
import type { CommitNote } from "./edits";
import type { EntityImageDiscoverySource } from "./image-discovery";
import type { CommitEntityImage } from "./image-mutations";
import type {
  TransferSessionRecord,
  TransferSessionStore,
  VerifyPreparedImageResult,
} from "./image-transfers";
import type { ValidatedImageMeta } from "./image-validation";
import type { CommitAliases } from "./alias-edits";
import type { CommitLabels } from "./label-edits";
import type { SharedMap } from "./map-reads";
import type { CommitMove } from "./move-edits";
import type { CommitRelationship } from "./relationship-edits";
import type { VaultAccessProvider } from "./scope";
/** The relay drops any larger message, so an answer must stay below this. */
export const MAX_REPLY_CHARS = 64_000;

/** A vault entry as the chat client may see it. */
export interface SharedNote {
  id: string;
  title: string;
  type: string;
  aliases: string[];
  labels: string[];
  parentId?: string | null;
  content: string;
  /** GM secrets. Always sent apart from `content` and named as such. */
  lore: string;
  /** True when players cannot see this entry, so its existence is a secret. */
  hidden: boolean;
  /** Lightweight image attachment counts for `get_entity`. */
  hasImage?: boolean;
  imageCount?: number;
  hiddenImageCount?: number;
}

/** Per-label vault usage summary, including how many carrying entries are hidden. */
export interface VaultLabelSummary {
  label: string;
  count: number;
  hiddenCount: number;
}

/** Lightweight vault entry metadata used for label/type/graph filtering before reads. */
export interface VaultNoteSummary {
  id: string;
  title: string;
  type: string;
  labels: string[];
  aliases?: string[];
  hidden: boolean;
  status?: string;
  tags?: string[];
  summary?: string;
  contentPreview?: string;
  content?: string;
  lore?: string;
  textLoaded?: boolean;
  /** True when description text is present (set when `includeBodies: false` omits bodies). */
  hasDescription?: boolean;
  image?: string;
  parent?: string;
  connections?: ReadonlyArray<{
    target: string;
    type?: string;
    hidden?: boolean;
  }>;
}

/** A link between the entry being read and another entry. */
export interface SharedConnection {
  id: string;
  title: string;
  type: string;
  /** "to" when the entry being read holds the link, "from" when the other does. */
  direction: "to" | "from";
  relation: string;
  label?: string;
  /** True when the link, or the entry at its other end, is a secret. */
  hidden: boolean;
  /** The stored link itself. Nesting is not a link, so it has none. */
  edge?: EdgeRef;
}

/** Options for bounded `NoteSource.listNotes` enumeration. */
export interface ListNotesOptions {
  /** Maximum raw entries to examine before throwing `VaultGraphAnalysisLimitError`. */
  maxExamined?: number;
  /** When false, omit `content`/`lore` bodies from summaries and set `hasDescription` when text is loaded. */
  includeBodies?: boolean;
}

/** Options for bounded `NoteSource.readNote` reads. */
export interface ReadNoteOptions {
  /** Maximum note byte size to read before throwing `VaultGraphAnalysisLimitError`. */
  maxBytes?: number;
}

/** The app's view of the vault that is open right now. */
export interface NoteSource {
  activeVaultId(): string | null;
  /**
   * Optional live authorization recheck for sources whose underlying grant
   * may be revoked or expire while async listings or reads are in flight.
   */
  isAuthorized?(): boolean | Promise<boolean>;
  /**
   * IDs of likely matches in the active vault, best first. These may match on
   * fields the client is not sent, so the bridge checks each one first.
   */
  findNotes(query: string, limit: number): Promise<string[]>;
  /** Reads one entry of the active vault, or null when it does not exist. */
  readNote(id: string, options?: ReadNoteOptions): Promise<SharedNote | null>;
  /** Links to and from one entry of the active vault, as they are right now. */
  connectionsOf(id: string): SharedConnection[];
  /** Counts normalised labels across entries visible to the paired GM. */
  listLabels?(): Promise<VaultLabelSummary[]>;
  /** Lists lightweight metadata for all entries visible to the paired GM. */
  listNotes?(options?: ListNotesOptions): Promise<VaultNoteSummary[]>;
  /**
   * Lists lightweight metadata for entries whose normalised title or alias
   * exactly matches `queryKey` (fast index path that avoids full vault scans
   * on inactive vaults). Falls back to `listNotes()` when omitted.
   */
  findExactNotes?(queryKey: string): Promise<VaultNoteSummary[]>;
  /** Reads image attachment metadata for one entry of the active vault, or null when missing. */
  readEntityImages?(id: string): Promise<EntityImageDiscoverySource | null>;
  /** Lists every map of the active vault, or null while they are not loaded. */
  listMaps?(): Promise<SharedMap[] | null>;
}

/** A NoteSource explicitly bound to a single authorised vaultId rather than mutable UI state. */
export interface VaultScopedNoteSource extends NoteSource {
  readonly vaultId: string;
}

/** What the user agreed to share: every entry of this vault, until then. */
export interface ShareGrant {
  readonly vaultId: string;
  readonly expiresAt: number;
  readonly grantId?: string;
  readonly connectionId?: string;
  readonly clientId?: string;
  readonly scope?: VaultGrantScope;
}

export interface BridgeCommand {
  name: string;
  value: string;
  envelope?: RequestEnvelope;
}

export type BridgeStatus =
  | "off"
  | "connecting"
  | "waiting-for-client"
  | "paired"
  /** The relay is out of reach. The share stands, and we keep trying. */
  | "reconnecting"
  | "ended";

export type BridgeEndReason =
  | "disconnected"
  | "vault-changed"
  | "vault-deleted"
  | "expired"
  | "connection-lost"
  | "opened-elsewhere"
  | "ended-elsewhere"
  | "refused"
  /** The check that this is a real browser could not be done. */
  | "unverified"
  /** The relay takes no more new connections today, or none at all. */
  | "full"
  | "closed"
  | "rate-limited"
  | "unreachable";

/** What lets a browser start a session. The staging trial has a password. */
export type RelayProof = { turnstile: string } | { secret: string };

/** What a reloaded page needs to pick its own share up again. */
export interface SavedShare {
  /** Lets its holder answer for this session, so it never leaves the device. */
  key: string;
  grant: ShareGrant;
  pairingCode: string;
  codeExpiresAt: number;
  /** The connected chat app, once there is one. */
  client?: string;
}

export type BridgeEndDetail = "newer_client_active";

export interface BridgeState {
  status: BridgeStatus;
  /** The vault being shared, or null when nothing is. */
  grant: ShareGrant | null;
  /** Shown to the user until a client pairs. */
  pairingCode: string | null;
  codeExpiresAt: number | null;
  /** The chat app's name, as the relay gives it. */
  client: string | null;
  canWrite?: boolean;
  /** Another vault is open, so every request is refused. The share stands. */
  paused?: boolean;
  /** Currently selected vault in multi-vault mode (`null` when none selected). */
  selectedVaultId?: string | null;
  endReason: BridgeEndReason | null;
  endDetail?: BridgeEndDetail;
}

export interface BridgeSocket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface OutboundEntityImageAsset {
  entityId: string;
  imageId: string;
  role: EntityImageRole;
  bytes: Uint8Array;
  mimeType: AcceptedImageTransferMimeType;
  width?: number;
  height?: number;
  sourceSha256?: string;
  fileName?: string;
  hiddenFromPlayers?: boolean;
}

export type OutboundImageReaderResult =
  | { ok: true; asset: OutboundEntityImageAsset }
  | {
      ok: false;
      errorCode:
        | "not_found"
        | "invalid_image_source"
        | "unsupported_mime"
        | "invalid_magic_bytes"
        | "too_large"
        | "unavailable";
      message: string;
    };

export type OutboundImageReader = (
  entityId: string,
  imageId: string,
  signal?: AbortSignal,
  expectedVaultId?: string,
) => Promise<OutboundImageReaderResult>;

export interface MapPreviewAsset {
  map: SharedMap;
  bytes: Uint8Array;
}

export type MapPreviewReaderResult =
  | { ok: true; asset: MapPreviewAsset }
  | {
      ok: false;
      errorCode:
        | Extract<OutboundImageReaderResult, { ok: false }>["errorCode"]
        | MapReadErrorCode;
      message: string;
    };

export type MapPreviewReader = (
  mapId: string,
  signal?: AbortSignal,
  expectedVaultId?: string,
) => Promise<MapPreviewReaderResult>;

export interface EncodedPreviewImage {
  bytes: Uint8Array;
  mimeType: PreviewImageMimeType;
  width: number;
  height: number;
}

export type PreviewImageEncoderResult =
  | { ok: true; preview: EncodedPreviewImage }
  | {
      ok: false;
      errorCode: "preview_too_large" | "unsupported_mime" | "unavailable";
      message: string;
    };

export type PreviewImageEncoder = (
  bytes: Uint8Array,
  meta: ValidatedImageMeta,
  signal?: AbortSignal,
) => Promise<PreviewImageEncoderResult>;

export interface BridgeDependencies {
  commitNote?: CommitNote;
  commitLabels?: CommitLabels;
  commitAliases?: CommitAliases;
  commitMove?: CommitMove;
  commitRelationship?: CommitRelationship;
  createRecord?: CreateRecord;
  commitEntityImage?: CommitEntityImage;
  transfers?: TransferSessionStore;
  appOrigin?: string;
  onTransferRequested?: (transfer: TransferSessionRecord) => void;
  onTransferReady?: (transfer: TransferSessionRecord) => void;
  verifyPreparedImage?: (
    bytes: Uint8Array,
    meta: ValidatedImageMeta,
  ) => Promise<VerifyPreparedImageResult>;
  relayUrl: string;
  /** Optional safe build identifier (e.g. `__APP_VERSION__`) for relay diagnostics. */
  clientVersion?: string;
  /** Finishes what is still under way in the vault. It must not take long. */
  beforeReply?: () => Promise<void>;
  source: NoteSource;
  vaultAccess?: VaultAccessProvider;
  /** Active authorised vault IDs for the current session (used by `vault_availability` probes). */
  getAuthorisedVaultIds?: () => ReadonlySet<string> | readonly string[];
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  createSocket?: (url: string, protocols: string[]) => BridgeSocket;
  now?: () => number;
  /**
   * Optional diagnostic signal (`tabVisible`) reporting whether the Codex
   * Cryptica tab is visually in front. No longer gates live open-tab image or
   * map operations.
   */
  isForeground?: () => boolean;
  /** Checks the current local per-vault consent before answering or writing. */
  isGrantAllowed?: (share: SavedShare, write: boolean) => boolean;
  /** Explicit user consent for temporary Cloudflare relay direct image fetches (default false). */
  allowDirectImageTransfer?: boolean | (() => boolean);
  /** Explicit user consent for outbound entity image previews and exports (default false). */
  allowOutboundImageExport?: boolean | (() => boolean);
  /** Reads a vault-local entity image attachment for outbound preview/export. */
  readEntityImageForExport?: OutboundImageReader;
  /** Reads the background image of a vault map for a preview. */
  readMapForPreview?: MapPreviewReader;
  /** Resizes and compresses an image to <= 512 px / <= 32 KiB JPEG or WebP for preview. */
  encodePreviewImage?: PreviewImageEncoder;
  onChange?: (state: BridgeState) => void;
  /** Called with the share when it starts or is renewed, and with null when it
   *  ends. A renewed share keeps its key. */
  remember?: (share: SavedShare | null) => void;
}
