import { z } from "zod";

/** Shared filter and keyset pagination query fields for share list endpoints. */
export function createShareListQueryFields(max: number, fallback: number) {
  return {
    generatorId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9-]*$/)
      .optional(),
    theme: z.string().trim().min(1).max(80).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    cursor: z.string().trim().min(1).max(400).optional(),
    limit: z
      .union([z.number(), z.string().regex(/^\d+$/)])
      .transform((value) => Number(value))
      .pipe(z.number().int().min(1).max(max))
      .default(fallback),
  };
}
