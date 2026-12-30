import { parseCreation, type Creation } from "schema";
import { Receipts } from "./edits";

export type CreateRecord = (
  command: Creation,
  current: () => boolean,
) => Promise<
  | { status: "saved"; id: string }
  | { status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }
>;

const reply = (status: string) => JSON.stringify({ status });
/** One queue per share. Validate again when a queued save starts. */
export class Creations {
  private receipts = new Receipts();
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private create: CreateRecord) {}
  async apply(name: string, value: string, current: () => boolean) {
    if (!current()) return reply("unavailable");
    let command;
    try {
      command = parseCreation(name, JSON.parse(value));
    } catch {
      return reply("invalid");
    }
    if (!command) return reply("invalid");
    const input = command;
    const key = JSON.stringify(input, Object.keys(input).sort());
    const known = this.receipts.find(input.requestId, key);
    if (known) return known;
    const result = this.tail
      .then(async () =>
        current()
          ? JSON.stringify(await this.create(input, current))
          : reply("unavailable"),
      )
      .catch(() => reply("unknown"));
    this.tail = result;
    return this.receipts.add(input.requestId, key, result);
  }
}
