import express from "express";
import helmet from "helmet";
import { httpLogger } from "./logger.js";
import { bookingsRouter } from "./bookings/routes.js";
import { concertsRouter } from "./concerts/routes.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { healthRouter } from "./health/routes.js";
import { ticketsRouter } from "./tickets/routes.js";

export function createApp(): express.Express {
  const app = express();
  app.use(helmet());
  app.use(httpLogger);
  app.use(express.json());

  app.use(healthRouter);
  app.use(concertsRouter);
  app.use(ticketsRouter);
  app.use(bookingsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
