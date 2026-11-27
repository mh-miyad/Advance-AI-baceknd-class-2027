export type OverallStatus = 'ok' | 'degraded' | 'down';
export type ServiceState = 'up' | 'down';

export type ServiceName = 'database' | 'redis' | 'aiEngine';

export interface ServiceHealth {
  status: ServiceState;
  latencyMs: number;
  error?: string;
}

export interface MemoryHealth {
  processRssMB: number;
  heapUsedMB: number;
  heapTotalMB: number;
  systemTotalMB: number;
  systemFreeMB: number;
  systemUsedPercent: number;
}

export interface HealthResponse {
  status: OverallStatus;
  version: string;
  port: number;
  environment: string;
  runtime: string;
  uptimeSeconds: number;
  timestamp: string;
  memory: MemoryHealth;
  services: Record<ServiceName, ServiceHealth>;
}
