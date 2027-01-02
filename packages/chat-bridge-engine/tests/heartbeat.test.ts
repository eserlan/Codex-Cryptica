import { afterEach, describe, expect, it, vi } from "vitest";
import { Heartbeat, PING, WAKE_ANSWER_MS } from "../src/heartbeat";

describe("Heartbeat", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses a wake answer timeout strictly below the relay 2000ms probe timeout", () => {
    expect(WAKE_ANSWER_MS).toBeGreaterThan(0);
    expect(WAKE_ANSWER_MS).toBeLessThan(2000);
  });

  it("is a safe no-op when wake() is called before start(), after stop(), or on non-ping relays", () => {
    vi.useFakeTimers();
    const ping = vi.fn();
    const onDead = vi.fn();
    const onStaleGreeting = vi.fn();
    const hb = new Heartbeat({
      ping,
      onDead,
      onStaleGreeting,
      now: () => Date.now(),
    });

    // Before start()
    hb.wake();
    vi.advanceTimersByTime(15_000);
    expect(ping).not.toHaveBeenCalled();
    expect(onDead).not.toHaveBeenCalled();
    expect(onStaleGreeting).not.toHaveBeenCalled();

    // After stop()
    hb.start();
    hb.stop();
    hb.wake();
    vi.advanceTimersByTime(15_000);
    expect(ping).not.toHaveBeenCalled();
    expect(onDead).not.toHaveBeenCalled();
    expect(onStaleGreeting).not.toHaveBeenCalled();

    // Relay does not answer pings (heard(false))
    hb.start();
    hb.heard(false);
    hb.wake();
    vi.advanceTimersByTime(30_000);
    expect(ping).not.toHaveBeenCalled();
    expect(onDead).not.toHaveBeenCalled();
    expect(onStaleGreeting).not.toHaveBeenCalled();
  });

  it("shortens pre-greeting timeout on wake() without sending ping and cancels if greeting arrives", () => {
    vi.useFakeTimers();
    let now = 0;
    const ping = vi.fn();
    const onDead = vi.fn();
    const onStaleGreeting = vi.fn();
    const hb = new Heartbeat({
      ping,
      onDead,
      onStaleGreeting,
      now: () => now,
    });

    hb.start();
    hb.wake();
    expect(ping).not.toHaveBeenCalled();

    // Greeting arrives in time before WAKE_ANSWER_MS
    now += 500;
    vi.advanceTimersByTime(500);
    hb.heard(true);
    now += WAKE_ANSWER_MS;
    vi.advanceTimersByTime(WAKE_ANSWER_MS);
    expect(onStaleGreeting).not.toHaveBeenCalled();
    expect(onDead).not.toHaveBeenCalled();

    // Hung pre-greeting socket tears down at WAKE_ANSWER_MS (< 2000ms) instead of 10s
    const staleHb = new Heartbeat({
      ping,
      onDead,
      onStaleGreeting,
      now: () => now,
    });
    staleHb.start();
    staleHb.wake();
    expect(ping).not.toHaveBeenCalled();
    now += WAKE_ANSWER_MS - 1;
    vi.advanceTimersByTime(WAKE_ANSWER_MS - 1);
    expect(onStaleGreeting).not.toHaveBeenCalled();
    now += 1;
    vi.advanceTimersByTime(1);
    expect(onStaleGreeting).toHaveBeenCalledOnce();
    expect(onDead).not.toHaveBeenCalled();
  });

  it("falls back to onDead for pre-greeting wake timeout when onStaleGreeting is omitted", () => {
    vi.useFakeTimers();
    let now = 0;
    const ping = vi.fn();
    const onDead = vi.fn();
    const hb = new Heartbeat({
      ping,
      onDead,
      now: () => now,
    });

    hb.start();
    hb.wake();
    now += WAKE_ANSWER_MS;
    vi.advanceTimersByTime(WAKE_ANSWER_MS);
    expect(ping).not.toHaveBeenCalled();
    expect(onDead).toHaveBeenCalledOnce();
  });

  it("sends ping on wake() after greeting and tears down within WAKE_ANSWER_MS on silence", () => {
    vi.useFakeTimers();
    let now = 0;
    const ping = vi.fn();
    const onDead = vi.fn();
    const hb = new Heartbeat({
      ping,
      onDead,
      now: () => now,
    });

    hb.start();
    hb.heard(true);
    hb.wake();
    expect(ping).toHaveBeenCalledOnce();
    expect(PING).toBe("ping");

    // Pong arrives before WAKE_ANSWER_MS
    now += WAKE_ANSWER_MS - 100;
    vi.advanceTimersByTime(WAKE_ANSWER_MS - 100);
    hb.heard();
    now += 500;
    vi.advanceTimersByTime(500);
    expect(onDead).not.toHaveBeenCalled();

    // Silence after wake triggers onDead at WAKE_ANSWER_MS
    hb.wake();
    expect(ping).toHaveBeenCalledTimes(2);
    now += WAKE_ANSWER_MS - 1;
    vi.advanceTimersByTime(WAKE_ANSWER_MS - 1);
    expect(onDead).not.toHaveBeenCalled();
    now += 1;
    vi.advanceTimersByTime(1);
    expect(onDead).toHaveBeenCalledOnce();
  });
});
