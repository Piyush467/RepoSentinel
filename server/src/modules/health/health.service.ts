import type { HealthCheckData } from "@reposentinel/shared";
import { checkDatabaseHealth, env } from "../../config/index.js";

const APPLICATION_NAME = "RepoSentinel API";
const APPLICATION_VERSION = "0.1.0";

export async function getHealthStatus(): Promise<HealthCheckData> {
  const databaseStatus = await checkDatabaseHealth();
  const overallStatus = databaseStatus === "connected" ? "ok" : "degraded";

  return {
    status: overallStatus,
    application: APPLICATION_NAME,
    version: APPLICATION_VERSION,
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    services: {
      database: databaseStatus,
    },
  };
}
