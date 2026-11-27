import { z } from "zod";

/** The single flat error envelope returned by Browser-facing Builder routes. */
/**
 * What kind of thing went wrong, which is orthogonal to `retryable`: a broken
 * build is not retryable yet an Agent can fix it, while a provider outage is
 * retryable and no Agent can. Only "code" failures may offer an Agent repair.
 */
export const PublicErrorCategorySchema = z.enum([
  "billing",
  "code",
  "infrastructure",
]);

export type PublicErrorCategory = z.infer<typeof PublicErrorCategorySchema>;

export const PublicErrorPayloadSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1).optional(),
  code: z.string().min(1).optional(),
  requestId: z.string().min(1).optional(),
  retryable: z.boolean().optional(),
  category: PublicErrorCategorySchema.optional(),
});

export type PublicErrorPayload = z.infer<typeof PublicErrorPayloadSchema>;
