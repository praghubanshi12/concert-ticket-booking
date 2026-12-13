import { Router } from "express";
import { pool } from "../db/pool.js";

export const healthRouter = Router();

// Checks the database, not just the process: an instance that cannot reach Postgres cannot
// book, so a load balancer should stop sending it traffic.
healthRouter.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (err) {
    req.log.warn({ err }, "health check failed");
    res.status(503).json({ status: "unavailable" });
  }
});
