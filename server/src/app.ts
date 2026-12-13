import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { env } from "./config/index.js";
import {
  errorHandler,
  notFoundHandler,
  requestLogger,
  type AuthRateLimitOptions,
} from "./middleware/index.js";
import { createApiV1Router } from "./modules/index.js";

export interface CreateAppOptions {
  authRateLimitOptions?: AuthRateLimitOptions;
}

export function createApp(options?: CreateAppOptions): Express {
  const app = express();

  app.disable("x-powered-by");

  app.use(helmet());
  app.use(
    cors({
      origin(requestOrigin, callback) {
        if (!requestOrigin || requestOrigin === env.CLIENT_URL) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    }),
  );
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(requestLogger);

  app.use("/api/v1", createApiV1Router({ authRateLimitOptions: options?.authRateLimitOptions }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
