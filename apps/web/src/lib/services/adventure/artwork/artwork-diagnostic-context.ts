import { z } from "zod";
import { adventureSessionSchema } from "@codex/adventure-engine";
import {
  ArtworkAssociationSchema,
  artworkDataUnchanged,
  readAdventureArtworkState,
} from "schema";
import type { ArtworkCatalogueReadiness } from "./catalogue-service";
import {
  presentCharacterSourceIds,
  type ArtworkNpcEntity,
  type ArtworkNpcSession,
} from "./npc-portrait-selection";

const CATALOGUE_VERSION_RE = /^[a-f0-9]{64}$/;
const isCatalogueVersion = (value: string): boolean =>
  CATALOGUE_VERSION_RE.test(value);

const entitySchema = z.object({
  id: z.string().min(1).max(160),
  title: z.string().optional(),
  type: z.string().optional(),
  kind: z.string().optional(),
  labels: z.array(z.string()).optional(),
  aliases: z.array(z.string()).optional(),
  image: z.string().optional(),
  adventureArtwork: z.unknown().optional(),
});

export const artworkDiagnosticContextSchema = z
  .object({
    version: z.literal(1),
    theme: z.string().max(120).nullable(),
    enabled: z.boolean(),
    catalogueStatus: z.enum(["ready", "loading", "failed", "disabled"]),
    catalogueVersion: z.string().refine(isCatalogueVersion).nullable(),
    people: adventureSessionSchema.shape.people
      .unwrap()
      .refine(
        (people) =>
          new Set(people.map((person) => person.id)).size === people.length,
      ),
    artwork: z.unknown().optional(),
    entities: z.record(z.string(), entitySchema),
  })
  .refine(
    (context) =>
      (context.catalogueStatus === "ready") ===
      (context.catalogueVersion !== null),
  );

export type ArtworkDiagnosticContext = z.infer<
  typeof artworkDiagnosticContextSchema
>;

/** The offline selector needs existence, not a private image path or bytes. */
function redactAssociation(raw: unknown): unknown {
  if (raw === undefined) return undefined;
  const parsed = ArtworkAssociationSchema.safeParse(raw);
  if (!parsed.success || !artworkDataUnchanged(parsed.data, raw))
    return { version: 0 };
  const { override } = parsed.data;
  if (override?.kind !== "snapshot") return parsed.data;
  return {
    ...parsed.data,
    override: {
      ...override,
      path: "images/artwork_redacted.webp",
      sha256: "0".repeat(64),
      ...(override.thumbnailPath
        ? { thumbnailPath: "images/artwork_redacted_thumb.webp" }
        : {}),
    },
  };
}

function projectAssociationState(session: ArtworkNpcSession): unknown {
  const state = readAdventureArtworkState(session.artwork);
  if (state.kind === "absent") return undefined;
  if (state.kind === "opaque") return { version: 0 };
  return {
    version: 1,
    associations: state.value.associations.map(({ subject, association }) => ({
      subject,
      association: redactAssociation(association),
    })),
  };
}

function projectEntity(entity: ArtworkNpcEntity): z.infer<typeof entitySchema> {
  const { id, title, type, kind, labels, aliases, image, adventureArtwork } =
    entity;
  return {
    id,
    title,
    type,
    kind,
    labels: labels ? [...labels] : undefined,
    aliases: aliases ? [...aliases] : undefined,
    image: image ? "available" : undefined,
    adventureArtwork: redactAssociation(adventureArtwork),
  };
}

/** Limit an intentionally GM-only copy to records referenced by visible state.
 * Never include an entire Vault or entity lore/content. People are the session's
 * player-visible identity index, including aliases used by the live selector. */
export function captureArtworkDiagnosticContext(
  session: ArtworkNpcSession,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  theme: string | undefined,
  enabled: boolean,
  readiness: ArtworkCatalogueReadiness,
): ArtworkDiagnosticContext {
  const sourceIds = new Set(presentCharacterSourceIds(session, entities));
  const add = (id: string | undefined) => {
    if (id) sourceIds.add(id);
  };
  add(
    session.places?.find((place) => place.id === session.currentPlaceId)
      ?.sourceRecordId,
  );

  const referenced = Object.fromEntries(
    [...sourceIds].flatMap((id) => {
      const entity = Object.hasOwn(entities, id) ? entities[id] : undefined;
      return entity ? [[id, projectEntity(entity)]] : [];
    }),
  );
  return {
    version: 1,
    theme: theme ?? null,
    enabled,
    catalogueStatus: readiness.status,
    catalogueVersion:
      readiness.status === "ready" ? readiness.catalogueVersion : null,
    people: (session.people ?? []).map(
      ({ id, name, aliases, linkedFactIds, sourceRecordId }) => ({
        id,
        name,
        aliases: [...aliases],
        linkedFactIds: [...linkedFactIds],
        sourceRecordId,
      }),
    ),
    artwork: projectAssociationState(session),
    entities: referenced,
  };
}
