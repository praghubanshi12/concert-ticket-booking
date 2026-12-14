import type { ErrorRequestHandler, RequestHandler, Response } from "express";

export const ERROR_CODE = Object.freeze({
  VALIDATION_ERROR: "VALIDATION_ERROR",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  CONCERT_NOT_FOUND: "CONCERT_NOT_FOUND",
  INSUFFICIENT_TICKETS: "INSUFFICIENT_TICKETS",
  HOLD_EXPIRED: "HOLD_EXPIRED",
  BOOKING_IN_PROGRESS: "BOOKING_IN_PROGRESS",
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  NOT_FOUND: "NOT_FOUND",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const);
export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE];

// HTTP status for each error code. The Record type makes a missing status a compile error.
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = Object.freeze({
  VALIDATION_ERROR: 400,
  PAYMENT_FAILED: 402,
  CONCERT_NOT_FOUND: 404,
  NOT_FOUND: 404,
  INSUFFICIENT_TICKETS: 409,
  HOLD_EXPIRED: 409,
  BOOKING_IN_PROGRESS: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  INTERNAL_ERROR: 500,
});

// Services throw business errors; errorHandler maps them to HTTP responses.
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options: { retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

// An oversized body reuses VALIDATION_ERROR with a 413 status.
const PAYLOAD_TOO_LARGE_STATUS = 413;
const BODY_TOO_LARGE = "entity.too.large";
const BODY_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  "entity.parse.failed": "The request body is not valid JSON.",
  [BODY_TOO_LARGE]: "The request body is too large.",
});
const BODY_UNREADABLE_MESSAGE = "The request body could not be read.";
const INTERNAL_ERROR_MESSAGE = "Something went wrong. Please try again.";

// body-parser rejects a bad body with an http-errors object carrying `type` and a 4xx `status`.
interface BodyParserError {
  type: string;
  status: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  if (typeof err !== "object" || err === null) return false;
  const { type, status } = err as Partial<BodyParserError>;
  return (
    typeof type === "string" &&
    typeof status === "number" &&
    status >= 400 &&
    status < 500
  );
}

export const notFoundHandler: RequestHandler = () => {
  throw new AppError(ERROR_CODE.NOT_FOUND, "This endpoint does not exist.");
};

function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
): void {
  res.status(status).json({ error: { code, message } });
}

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  // Once a response has started only Express can end it, by closing the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof AppError) {
    if (err.retryAfterSeconds !== undefined) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
    }
    sendError(res, ERROR_STATUS[err.code], err.code, err.message);
    return;
  }

  if (isBodyParserError(err)) {
    const status =
      err.type === BODY_TOO_LARGE
        ? PAYLOAD_TOO_LARGE_STATUS
        : ERROR_STATUS[ERROR_CODE.VALIDATION_ERROR];
    sendError(
      res,
      status,
      ERROR_CODE.VALIDATION_ERROR,
      BODY_ERROR_MESSAGES[err.type] ?? BODY_UNREADABLE_MESSAGE,
    );
    return;
  }

  // Details go to the log only; a 500 response never includes SQL or stack traces.
  req.log.error({ err }, "unhandled error");
  sendError(
    res,
    ERROR_STATUS[ERROR_CODE.INTERNAL_ERROR],
    ERROR_CODE.INTERNAL_ERROR,
    INTERNAL_ERROR_MESSAGE,
  );
};
