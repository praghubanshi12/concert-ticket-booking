import { randomUUID } from "node:crypto";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { errorHandler, notFoundHandler } from "./errors.js";
import { healthRouter } from "./health/routes.js";

// Lowercase because Node lowercases incoming header names; setHeader ignores case.
const REQUEST_ID_HEADER = "x-request-id";
// A caller's id is reused only if it is short and plain, so it cannot inject lines or bloat logs.
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export const httpLogger = pinoHttp({
  // Reusing the caller's id lets one booking be traced across a proxy and many API replicas.
  genReqId: (req, res) => {
    const incoming = req.headers[REQUEST_ID_HEADER];
    const id =
      typeof incoming === "string" && VALID_REQUEST_ID.test(incoming)
        ? incoming
        : randomUUID();
    res.setHeader(REQUEST_ID_HEADER, id);
    return id;
  },
});

export const logger = httpLogger.logger;

export function createApp(): express.Express {
  const app = express();
  app.use(helmet());
  app.use(httpLogger);
  app.use(express.json());

  app.use(healthRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
