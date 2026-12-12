import {
  ERROR_CODE,
  type BookingView,
  type Concert,
  type CreateBookingBody,
  type TierAvailability,
  type UserBookingView,
} from "./types";

export class ApiError extends Error {
  // 0 when no response arrived at all.
  readonly status: number;
  readonly code: string;
  // Only what the server sent; whoever waits decides the default (config.ts).
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface ErrorEnvelope {
  error: { code: string; message: string };
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const { error } = value;
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    typeof error.code === "string" &&
    typeof error.message === "string"
  );
}

// Whole seconds only; the HTTP-date form (which this API never sends) reads as absent.
function parseRetryAfter(header: string | null): number | undefined {
  return header !== null && /^\d+$/.test(header) ? Number(header) : undefined;
}

// For callers that must store whatever a request threw. Anything that is not an ApiError
// is a client bug, but the buyer still gets a message instead of a stuck page.
export function toApiError(err: unknown): ApiError {
  return err instanceof ApiError
    ? err
    : new ApiError(0, ERROR_CODE.UNEXPECTED_RESPONSE, String(err));
}

function unexpectedResponse(response: Response): ApiError {
  return new ApiError(
    response.status,
    ERROR_CODE.UNEXPECTED_RESPONSE,
    `The server sent an unexpected response (HTTP ${response.status}).`,
  );
}

// An aborted request is not an error: the caller asked to stop waiting and will drop the
// result. Everything else becomes an ApiError so the UI has one shape to handle.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(path, init);
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new ApiError(
      0,
      ERROR_CODE.NETWORK_ERROR,
      "Could not reach the server. Check your connection and try again.",
    );
  }
  try {
    body = await response.json();
  } catch (err) {
    if (init.signal?.aborted) throw err;
    // A proxy or gateway error page, or a truncated body.
    throw unexpectedResponse(response);
  }
  if (response.ok) return body as T;
  if (isErrorEnvelope(body)) {
    throw new ApiError(
      response.status,
      body.error.code,
      body.error.message,
      parseRetryAfter(response.headers.get("Retry-After")),
    );
  }
  throw unexpectedResponse(response);
}

export async function getConcerts(signal?: AbortSignal): Promise<Concert[]> {
  const body = await request<{ concerts: Concert[] }>("/api/concerts", {
    signal,
  });
  return body.concerts;
}

export async function getTickets(
  concertId: number,
  signal?: AbortSignal,
): Promise<TierAvailability[]> {
  const body = await request<{ tiers: TierAvailability[] }>(
    `/api/concerts/${concertId}/tickets`,
    { signal },
  );
  return body.tiers;
}

export async function getMyBookings(
  userId: string,
  signal?: AbortSignal,
): Promise<UserBookingView[]> {
  const body = await request<{ bookings: UserBookingView[] }>("/api/bookings", {
    headers: { "X-User-Id": userId },
    signal,
  });
  return body.bookings;
}

// Only useCreateBooking calls this: it owns the idempotency key.
export function createBooking(
  concertId: number,
  userId: string,
  idempotencyKey: string,
  body: CreateBookingBody,
  signal?: AbortSignal,
): Promise<BookingView> {
  return request<BookingView>(`/api/concerts/${concertId}/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-User-Id": userId,
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
    signal,
  });
}
