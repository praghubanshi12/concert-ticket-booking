import { z } from "zod";
import { config } from "../config.js";
import { SIMULATED_PAYMENT } from "../constants/simulated-payment.js";
import { TIER } from "../constants/tiers.js";

export const idempotencyKeyHeader = z
  .string({ error: "The Idempotency-Key header is required." })
  .regex(
    /^[A-Za-z0-9_-]{8,128}$/,
    "Idempotency-Key must be 8-128 letters, digits, '-' or '_'.",
  );

// Strict objects reject unknown keys, so a client cannot send `priceCents` or `totalCents`
// and hope it is used: the total always comes from server prices.
const bookingItem = z.strictObject({
  tier: z.enum(TIER),
  quantity: z.number().int().min(1).max(config.maxQuantityPerTier),
});

export const createBookingBody = z.strictObject({
  items: z
    .array(bookingItem)
    .min(1)
    // A repeated tier would dodge the per-tier maximum.
    .refine(
      (items) => new Set(items.map((item) => item.tier)).size === items.length,
      "Each tier may appear only once.",
    ),
  simulatePayment: z.enum(SIMULATED_PAYMENT).default(SIMULATED_PAYMENT.SUCCESS),
});

export type CreateBookingBody = z.infer<typeof createBookingBody>;
