import { Router } from "express";
import { concertExists } from "../concerts/repository.js";
import { AppError, ERROR_CODE } from "../errors.js";
import { concertIdParam, parseOrThrow } from "../validation.js";
import { listAvailability } from "./repository.js";

export const ticketsRouter = Router();

ticketsRouter.get("/api/concerts/:concertId/tickets", async (req, res) => {
  const concertId = parseOrThrow(concertIdParam, req.params.concertId);
  const tiers = await listAvailability(concertId);
  // The hottest read path (every client polls it), so the existence check runs only when
  // nothing is available: either the concert is sold out or it does not exist.
  if (
    tiers.every((tier) => tier.available === 0) &&
    !(await concertExists(concertId))
  ) {
    throw new AppError(
      ERROR_CODE.CONCERT_NOT_FOUND,
      "This concert does not exist.",
    );
  }
  res.json({ tiers });
});
