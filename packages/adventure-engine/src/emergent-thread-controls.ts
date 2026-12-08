import type { AdventureSession, EmergentThreadStatus } from "./types";

export function setFocusedEmergentThread(
  session: AdventureSession,
  threadId: string | null,
): AdventureSession {
  if (
    threadId !== null &&
    !(session.emergentThreads ?? []).some((t) => t.id === threadId)
  ) {
    return session;
  }
  return { ...session, focusedEmergentThreadId: threadId };
}

export function updateEmergentThreadStatus(
  session: AdventureSession,
  threadId: string,
  status: EmergentThreadStatus,
): AdventureSession {
  const threads = session.emergentThreads ?? [];
  if (!threads.some((t) => t.id === threadId)) return session;
  const nextThreads = threads.map((t) =>
    t.id === threadId ? { ...t, status } : t,
  );
  const clearFocus =
    status !== "open" && session.focusedEmergentThreadId === threadId;
  return {
    ...session,
    emergentThreads: nextThreads,
    ...(clearFocus ? { focusedEmergentThreadId: null } : {}),
  };
}

export function linkEmergentThreadToScenario(
  session: AdventureSession,
  threadId: string,
  scenarioId: string,
): AdventureSession {
  const threads = session.emergentThreads ?? [];
  const hasScenario = (session.scenarioCollection?.items ?? []).some(
    (item) => item.id === scenarioId,
  );
  if (!hasScenario || !threads.some((t) => t.id === threadId)) return session;
  return {
    ...session,
    emergentThreads: threads.map((t) =>
      t.id === threadId ? { ...t, linkedScenarioId: scenarioId } : t,
    ),
  };
}
