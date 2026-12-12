import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

export function createBullMqConnection(label: string): Redis {
  const connection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  connection.on("error", (error) => {
    logger.warn(`Redis connection warning (${label})`, {
      error: error.message,
    });
  });

  return connection;
}
