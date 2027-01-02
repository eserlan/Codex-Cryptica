/** Sent on an idle line. The relay answers without waking its own code. */
export const PING = "ping";
// Together well under the 25 seconds that the relay holds a request, so that a
// request sent just after the line died still gets its answer.
const IDLE_MS = 15_000;
const ANSWER_MS = 4000;
/**
 * For a user who has just come back to the page, and may be waiting.
 * Kept strictly below the relay's PROBE_MS (2000 ms) so dead sockets tear down
 * before an outbound readiness probe times out.
 */
export const WAKE_ANSWER_MS = 1500;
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
  private greeted = false;
  private waiting = false;

  constructor(
    private readonly deps: {
      ping: () => void;
      onDead: () => void;
      onStaleGreeting?: () => void;
      now: () => number;
    },
  ) {}

  /** The connection was opened. The relay should greet it soon. */
  start(): void {
    this.stop();
    this.pings = false;
    this.greeted = false;
    this.expect(GREETING_MS, () => this.deps.onDead());
  }

  /** Something arrived. Older relays do not answer pings, so none are sent. */
  heard(answersPings = this.pings): void {
    this.stop();
    this.greeted = true;
    this.pings = answersPings;
    if (answersPings) this.timer = setTimeout(() => this.check(), IDLE_MS);
  }

  /** Asks the relay for a sign of life, unless that is already under way. */
  check(patience = ANSWER_MS): void {
    if (!this.pings || this.waiting) return;
    this.deps.ping();
    this.expect(patience, () => this.deps.onDead());
  }

  /** The page is open/active again. */
  wake(): void {
    if (this.pings) {
      // An older question may have been asked on the way to sleep.
      this.waiting = false;
      this.check(WAKE_ANSWER_MS);
      return;
    }
    // Before the initial greeting arrives, shorten the greeting deadline rather
    // than waiting the full GREETING_MS or ignoring wake() on a hung socket.
    if (!this.greeted && this.waiting) {
      this.expect(WAKE_ANSWER_MS, () =>
        (this.deps.onStaleGreeting ?? this.deps.onDead)(),
      );
    }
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
