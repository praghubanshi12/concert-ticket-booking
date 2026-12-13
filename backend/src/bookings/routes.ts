import { Router } from "express";
import { concertIdParam, parseOrThrow, userIdHeader } from "../validation.js";
import { createBookingBody, idempotencyKeyHeader } from "./schemas.js";
import { listBookingsForUser } from "./repository.js";
import { createBooking } from "./service.js";

export const bookingsRouter = Router();

bookingsRouter.post("/api/concerts/:concertId/bookings", async (req, res) => {
  const concertId = parseOrThrow(concertIdParam, req.params.concertId);
  const userId = parseOrThrow(userIdHeader, req.get("X-User-Id"));
  const idempotencyKey = parseOrThrow(
    idempotencyKeyHeader,
    req.get("Idempotency-Key"),
  );
  const body = parseOrThrow(createBookingBody, req.body);

  const booking = await createBooking({
    concertId,
    userId,
    idempotencyKey,
    body,
  });
  res.status(201).json(booking);
});

// Mock users (no auth, per the assignment): whoever sends X-User-Id sees that user's bookings.
bookingsRouter.get("/api/bookings", async (req, res) => {
  const userId = parseOrThrow(userIdHeader, req.get("X-User-Id"));
  res.json({ bookings: await listBookingsForUser(userId) });
});
