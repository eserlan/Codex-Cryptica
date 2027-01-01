import { z } from "zod";

export const ConnectionTypeSchema = z.enum([
  "friendly",
  "enemy",
  "neutral",
  "located_in",
  "related_to",
  "knows",
  "owns",
  "part_of",
  "secret_advisor",
  // Family relationship types (Family Tree view). parent_of <-> child_of are
  // inverses; spouse_of and sibling_of are symmetric (their own inverse). The
  // brother/sister wording is carried in the connection `label`, not the type.
  "parent_of",
  "child_of",
  "spouse_of",
  "sibling_of",
]);

export const ConnectionSchema = z.object({
  target: z.string(), // Target Entity ID
  type: ConnectionTypeSchema.or(z.string()).default("neutral"), // Allow custom types, default to neutral
  strength: z.number().min(0).max(1).default(1),
  label: z.string().optional(), // Custom text label (e.g. "Brother", "Rival")
  // Hidden connections stay in the vault and in the entity's connection list,
  // but are left out of the graph and the Connections diagram.
  hidden: z.boolean().optional(),
  // GM-only connections are drawn for the GM like any other, but never reach
  // players, even when the entries at both ends do.
  gmOnly: z.boolean().optional(),
});

export type Connection = z.infer<typeof ConnectionSchema>;

/**
 * Whether players must not learn of a connection. Use this for anything
 * player-facing; `hidden` alone only answers "is it drawn on the graph?".
 */
export const isPrivateConnection = (
  connection: Pick<Connection, "hidden" | "gmOnly"> | undefined,
): boolean => connection?.hidden === true || connection?.gmOnly === true;
