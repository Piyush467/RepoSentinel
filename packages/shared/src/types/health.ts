export type ServiceConnectivityStatus = "connected" | "disconnected" | "degraded";

export type ApiHealthStatus = "ok" | "degraded";

export interface HealthCheckData {
  status: ApiHealthStatus;
  application: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  services: {
    database: ServiceConnectivityStatus;
  };
}
