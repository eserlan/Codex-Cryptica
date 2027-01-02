import { parseCreation, type Creation } from "schema";
import { QueuedWrites } from "./queued-writes";

export type CreateRecord = (
  command: Creation,
  current: () => boolean,
) => Promise<
  | { status: "saved"; id: string }
  | { status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }
>;

/** One queue per share. */
export class Creations extends QueuedWrites<Creation> {
  constructor(create: CreateRecord) {
    super(parseCreation, create);
  }
}
