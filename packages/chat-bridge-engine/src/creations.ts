import { parseCreation, type Creation } from "schema";
export type CreateRecord = (
  command: Creation,
  current: () => boolean,
) => Promise<
  | { status: "saved"; id: string }
  | { status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }
>;

const reply = (status: string) => JSON.stringify({ status });
/** One queue per authenticated socket. Validate again when a queued save starts. */
export class Creations {
  private receipts = new Map<
    string,
    { key: string; result: Promise<string> }
  >();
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
    const known = this.receipts.get(input.requestId);
    if (known) return known.key === key ? known.result : reply("conflict");
    const result = this.tail
      .then(async () =>
        current()
          ? JSON.stringify(await this.create(input, current))
          : reply("unavailable"),
      )
      .catch(() => reply("unknown"));
    this.tail = result;
    if (this.receipts.size >= 32)
      this.receipts.delete(this.receipts.keys().next().value!);
    this.receipts.set(input.requestId, { key, result });
    return result;
  }
}
