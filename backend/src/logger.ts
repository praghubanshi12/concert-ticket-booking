import { randomUUID } from "node:crypto";
import { pinoHttp } from "pino-http";

// Lowercase because Node lowercases incoming header names; setHeader ignores case.
const REQUEST_ID_HEADER = "x-request-id";
// A caller's id is reused only if it is short and plain, to keep the logs safe.
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const HEALTH_PATH = "/health";

export const httpLogger = pinoHttp({
  // Reusing the caller's id lets a request be traced across the proxy and API replicas.
  genReqId: (req, res) => {
    const incoming = req.headers[REQUEST_ID_HEADER];
    const id =
      typeof incoming === "string" && VALID_REQUEST_ID.test(incoming)
        ? incoming
        : randomUUID();
    res.setHeader(REQUEST_ID_HEADER, id);
    return id;
  },
  // The Docker healthcheck calls /health every 2s; log it only when it fails.
  customLogLevel: (req, res, err) =>
    req.url?.split("?")[0] === HEALTH_PATH && !err && res.statusCode < 400
      ? "silent"
      : "info",
  // Headers are left out to keep lines short; the request id still links each line.
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});

export const logger = httpLogger.logger;
