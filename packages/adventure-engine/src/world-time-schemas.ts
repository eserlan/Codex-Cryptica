import { z } from "zod";
import { id, text } from "./schema-primitives";

const worldTimeEventSchema = z
  .object({
    id,
    turnId: id,
    atMinute: z.number().int().nonnegative(),
    threadId: id,
    text,
  })
  .strict();

export const worldTimeSchema = z
  .object({
    version: z.literal(1),
    elapsedMinutes: z.number().int().min(0).max(52_560_000),
    events: z.array(worldTimeEventSchema).max(80),
  })
  .strict();

export const timeAdvanceSchema = z
  .object({
    minutes: z.number().int().min(1).max(43_200),
    cause: text,
    developments: z.array(z.object({ threadId: id, text }).strict()).max(3),
  })
  .strict();

const eventClockEventSchema = z
  .object({
    id,
    turnId: id,
    fromStep: z.number().int().min(0).max(100),
    toStep: z.number().int().min(0).max(100),
    cause: text.max(240),
  })
  .strict();

export const eventClockSchema = z
  .object({
    version: z.literal(1),
    steps: z.number().int().min(1).max(100),
    currentStep: z.number().int().min(0).max(100),
    movedBy: text.max(240).optional(),
    events: z.array(eventClockEventSchema).max(80),
  })
  .strict()
  .refine((clock) => clock.currentStep <= clock.steps, {
    message: "currentStep cannot exceed steps",
  });

export const clockAdvanceSchema = z
  .object({
    steps: z.number().int().min(1).max(4),
    cause: text.max(240),
  })
  .strict();
