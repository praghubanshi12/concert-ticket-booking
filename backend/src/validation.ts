import { z } from "zod";
import { AppError, ERROR_CODE } from "./errors.js";

// Postgres `integer` max. A larger id would pass a plain positive check, reach the query
// and fail there as a 500 instead of a 400.
const MAX_POSTGRES_INTEGER = 2_147_483_647;

// Digits only, so "1e3", " 1" and "0x10" are rejected rather than coerced into an id.
export const concertIdParam = z
  .string()
  .regex(/^[1-9][0-9]{0,9}$/, "Concert id must be a positive whole number.")
  .transform(Number)
  .pipe(z.number().max(MAX_POSTGRES_INTEGER));

// The mock user id ends up in logs and SQL parameters, so it stays short and plain.
export const userIdHeader = z
  .string({ error: "The X-User-Id header is required." })
  .regex(
    /^[A-Za-z0-9_-]{1,64}$/,
    "X-User-Id must be 1-64 letters, digits, '-' or '_'.",
  );

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) =>
        issue.path.length > 0
          ? `${issue.path.join(".")}: ${issue.message}`
          : issue.message,
      )
      .join("; ");
    throw new AppError(ERROR_CODE.VALIDATION_ERROR, message);
  }
  return result.data;
}
