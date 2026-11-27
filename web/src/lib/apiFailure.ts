import {
  PublicErrorPayloadSchema,
  type PublicErrorCategory,
} from "@spark-canvas/contracts";

export class SparkApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly retryable: boolean | undefined;
  /** What kind of failure this is, independent of `retryable`: only "code" is worth handing to an agent to fix. */
  readonly category: PublicErrorCategory | undefined;

  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      retryable?: boolean;
      category?: PublicErrorCategory;
    },
  ) {
    super(message);
    this.name = "SparkApiError";
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.category = options.category;
  }
}

export interface ParsedSparkApiFailureBody {
  message?: string;
  code?: string;
  retryable?: boolean;
  category?: PublicErrorCategory;
}

/** Parse the single flat browser error envelope. */
export function parseSparkApiFailureBody(
  value: unknown,
): ParsedSparkApiFailureBody {
  const parsed = PublicErrorPayloadSchema.safeParse(value);
  if (!parsed.success) return {};
  const body = parsed.data;
  const message = body.message ?? body.error;
  return {
    message,
    ...(body.code ? { code: body.code } : {}),
    ...(body.retryable === undefined ? {} : { retryable: body.retryable }),
    ...(body.category ? { category: body.category } : {}),
  };
}

/** Whether a failed lifecycle mutation is safe to retry automatically. */
export function isRetryableSparkApiFailure(error: unknown): boolean {
  if (error instanceof SparkApiError) {
    if (error.retryable !== undefined) return error.retryable;
    return (
      error.status === 408 ||
      error.status === 425 ||
      error.status === 429 ||
      error.status >= 500
    );
  }
  // Browser fetch reports transport failures as TypeError. Those are the
  // expected case while the local server is restarting.
  return error instanceof TypeError;
}
