/** Sent on an idle line. The relay answers without waking its own code. */
export const PING = "ping";
// Together well under the 25 seconds that the relay holds a request, so that a
// request sent just after the line died still gets its answer.
const IDLE_MS = 15_000;
const ANSWER_MS = 4000;
/** For a user who has just come back to the page, and may be waiting. */
const WAKE_ANSWER_MS = 2500;
/** From opening a connection until the relay's first message. */
const GREETING_MS = 10_000;

type Timer = ReturnType<typeof setTimeout>;

/**
 * Notices a dead connection. A phone that changes network, or a laptop that
 * slept, often keeps a WebSocket that looks open but carries nothing.
 */
export class Heartbeat {
  private timer: Timer | null = null;
  private pings = false;
  private waiting = false;

  constructor(
    private readonly deps: {
      ping: () => void;
      onDead: () => void;
      now: () => number;
    },
  ) {}

  /** The connection was opened. The relay should greet it soon. */
  start(): void {
    this.expect(GREETING_MS, () => this.deps.onDead());
  }

  /** Something arrived. Older relays do not answer pings, so none are sent. */
  heard(answersPings = this.pings): void {
    this.stop();
    this.pings = answersPings;
    if (answersPings) this.timer = setTimeout(() => this.check(), IDLE_MS);
  }

  /** Asks the relay for a sign of life, unless that is already under way. */
  check(patience = ANSWER_MS): void {
    if (!this.pings || this.waiting) return;
    this.deps.ping();
    this.expect(patience, () => this.deps.onDead());
  }

  /** The page is in front again. */
  wake(): void {
    if (!this.pings) return;
    // An older question may have been asked on the way to sleep.
    this.waiting = false;
    this.check(WAKE_ANSWER_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.waiting = false;
  }

  private expect(patience: number, onSilence: () => void): void {
    this.stop();
    this.waiting = true;
    const askedAt = this.deps.now();
    this.timer = setTimeout(() => {
      this.waiting = false;
      // The page itself was frozen or busy, so an answer may be next in line.
      const slept = this.deps.now() - askedAt > patience + 1500;
      if (slept && this.pings) this.check();
      else onSilence();
    }, patience);
  }
}
