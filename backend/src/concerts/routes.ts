import { Router } from "express";
import { listConcerts } from "./repository.js";

export const concertsRouter = Router();

concertsRouter.get("/api/concerts", async (_req, res) => {
  res.json({ concerts: await listConcerts() });
});
