export type AppErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "invalid_input"
  | "payment_required"
  | "listing_limit_reached"
  | "contact_details_in_listing"
  | "rate_limited"
  | "conflict"
  | "provider_unavailable";

const HTTP: Record<AppErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid_input: 400,
  payment_required: 402,
  listing_limit_reached: 402,
  contact_details_in_listing: 422,
  rate_limited: 429,
  conflict: 409,
  provider_unavailable: 502,
};

/** Expected business errors. Anything else is a bug and surfaces as 500. */
export class AppError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: AppErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.httpStatus = HTTP[code];
  }
}
